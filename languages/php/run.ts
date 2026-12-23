/**
 * The run worker of the PHP package: serves `run` with PHP's command-line
 * interpreter (engine.ts), a fresh instance for each run. What the program
 * writes is streamed as text, HTML too. Where all of it is a web page (page.ts),
 * the page follows as an item of its own, drawn by the host.
 * PHP's messages (warnings, fatal errors, an uncaught exception with its
 * stack) go to stderr as PHP words them, and to a diagnostic at their line. The
 * page's hidden code runs first, as a file of its own (files.ts).
 * The reader's input text is STDIN (`fgets(STDIN)`, `readline()`,
 * `php://stdin`), and their arguments are `$argv[1]` on.
 *
 * Nothing can interrupt PHP from outside, so a program that never ends is the
 * host's timeout, which restarts this worker (the framework's
 * docs/protocol.md §4.4).
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { ahead, loadPhp, MAIN, type Outcome, SETUP } from "./engine.ts";
import { runFiles } from "./files.ts";
import { diagnostics, isError, stopped } from "./messages.ts";
import { PrintedPage } from "./page.ts";

interface Config {
  outputs: OutputDecl[];
}

type Stream = "stdout" | "stderr";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** How the program ended. The `id` keeps it apart from what the program wrote to stderr. */
const stderr = (text: string): Item => ({
  kind: "text/x-ansi",
  id: "end",
  data: { stream: "stderr", text },
});

async function start(config: Config) {
  // The next run's instance is made while the reader looks at the last one's output.
  const instance = await ahead(await loadPhp());

  serve({
    name: "php",
    outputs: config.outputs,
    produce: {
      run: async ({ document, context, firstLine, emit, stdin, argv, signal }) => {
        // The only wait: from here on a run holds the worker until it ends.
        const php = await instance();
        signal.throwIfAborted();

        let pending: { stream: Stream; text: string } | undefined;
        // The first 50 writes are sent at once, for a program that then never ends (the timeout) to
        // show them whole: PHP writes a message in several pieces. What follows is sent at most
        // every 40 ms.
        let atOnce = 50;
        let flushed = 0;
        const flush = () => {
          if (pending === undefined) return;
          emit([{ kind: "text/x-ansi", data: pending }]);
          pending = undefined;
          flushed = performance.now();
        };
        const { hidden, code } = runFiles(
          document.text,
          firstLine,
          context.filter((c) => c.role === "prelude" || c.role === "setup"),
        );

        const page = new PrintedPage();
        let outcome: Outcome;
        try {
          outcome = php.run(code.text, {
            ...(hidden === undefined ? {} : { setup: hidden.text }),
            ...(stdin === undefined ? {} : { stdin }),
            ...(argv === undefined ? {} : { argv }),
            write(stream, text) {
              if (stream === "stdout") page.add(text);
              if (pending !== undefined && pending.stream !== stream) flush();
              pending = { stream, text: (pending?.text ?? "") + text };
              if (atOnce-- > 0 || performance.now() - flushed > 40) flush();
            },
          });
        } catch (error) {
          flush();
          const why = stopped(error);
          if (why === undefined) throw error;
          return { status: "error", items: [stderr(`PHP stopped: ${why}.\n`)] };
        }
        flush();

        const items: Item[] = [];
        if (page.text !== undefined) items.push({ kind: "text/html", data: page.text });
        const { status, reports } = outcome;
        if (status !== 0 && !reports.some(isError))
          items.push(stderr(`The program exited with status ${status}.\n`));
        const data = [
          ...(hidden === undefined ? [] : diagnostics(hidden, SETUP, reports)),
          ...diagnostics(code, MAIN, reports),
        ];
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
