/**
 * The run worker of the PHP package: serves `run` with PHP's command-line
 * interpreter (engine.ts), a fresh instance for each run. What the program
 * writes is streamed as text: HTML too, which is shown and not rendered.
 * PHP's messages (warnings, fatal errors, an uncaught exception with its
 * stack) go to stderr as PHP words them, and to a diagnostic at their line.
 * The reader's input text is STDIN (`fgets(STDIN)`, `readline()`,
 * `php://stdin`), and their arguments are `$argv[1]` on.
 *
 * Nothing can interrupt PHP from outside, so a program that never ends is the
 * host's timeout, which restarts this worker (the framework's
 * docs/protocol.md §4.4).
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { ahead, loadPhp, MAIN, type Outcome } from "./engine.ts";
import { diagnostics, isError } from "./messages.ts";

interface Config {
  outputs: OutputDecl[];
}

type Stream = "stdout" | "stderr";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

const stderr = (text: string): Item => ({
  kind: "text/x-ansi",
  data: { stream: "stderr", text },
});

async function start(config: Config) {
  // The next run's instance is made while the reader looks at the last one's output.
  const instance = await ahead(await loadPhp());

  serve({
    name: "php",
    outputs: config.outputs,
    produce: {
      run: async ({ document, context, emit, stdin, argv, signal }) => {
        // The only wait: from here on a run holds the worker until it ends.
        const php = await instance();
        signal.throwIfAborted();

        let pending: { stream: Stream; text: string } | undefined;
        // Output is sent at most every 40 ms, but the first write at once: a program that then
        // never ends (the timeout) still shows it.
        let flushed = Number.NEGATIVE_INFINITY;
        const flush = () => {
          if (pending === undefined) return;
          emit([{ kind: "text/x-ansi", data: pending }]);
          pending = undefined;
          flushed = performance.now();
        };
        // Context files are PHP files of their own, run before the program: they keep their lines.
        const before = context.filter((c) => c.role === "prelude" || c.role === "setup");
        const files = Object.fromEntries(before.map((c, i) => [`context-${i + 1}.php`, c.text]));

        let outcome: Outcome;
        try {
          outcome = php.run(document.text, {
            files,
            before: Object.keys(files),
            ...(stdin === undefined ? {} : { stdin }),
            ...(argv === undefined ? {} : { argv }),
            write(stream, text) {
              if (pending !== undefined && pending.stream !== stream) flush();
              pending = { stream, text: (pending?.text ?? "") + text };
              if (performance.now() - flushed > 40) flush();
            },
          });
        } catch (error) {
          flush();
          // The host's stack ran out in PHP's C code, as in a callback that calls itself.
          if (!(error instanceof RangeError || error instanceof WebAssembly.RuntimeError))
            throw error;
          return {
            status: "error",
            items: [stderr(`PHP stopped: ${error.message} (its C stack or its memory ran out)\n`)],
          };
        }
        flush();

        const items: Item[] = [];
        const { status, reports } = outcome;
        if (status !== 0 && !reports.some(isError))
          items.push(stderr(`The program exited with status ${status}.\n`));
        const data = diagnostics(document.text, MAIN, reports);
        if (data.length > 0)
          items.push({ kind: "application/vnd.playground.diagnostics+json", data });
        return { status: status === 0 ? "ok" : "error", items };
      },
    },
  });
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<Config>)
    .then(start),
);
