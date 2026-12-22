/**
 * The run worker of the BQN package, on CBQN in WebAssembly (engine.ts):
 *
 *   run      runs the program as `bqn main.bqn` runs a file, in a fresh CBQN: streams what it
 *            prints (`text/x-ansi`), then shows the last line's value as CBQN's REPL does
 *            (`text/plain`). An error is CBQN's own report on stderr, and a diagnostic at the
 *            innermost place it names. `•GetLine` and `•term.CharB` read the reader's input text,
 *            `•args` holds their arguments.
 *   explain  draws how each statement is parsed, by CBQN's `)explain`. It runs nothing.
 *
 * Nothing interrupts CBQN from outside, so a program that never ends is the host's timeout,
 * which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { FILE, loadEngine } from "./engine.ts";
import { diagnostic } from "./places.ts";
import { plain, statements } from "./tokens.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** How the program ended. The `id` keeps it apart from what the program wrote to stderr. */
const stderr = (text: string): Item => ({
  kind: "text/x-ansi",
  id: "end",
  data: { stream: "stderr", text },
});

/** How many writes are sent as they come, before they are gathered. */
const AT_ONCE = 100;

/** Whether the REPL would show the program's value: not an assignment's, nor what `•Show` printed. */
function shows(text: string): boolean {
  const last = statements(text).at(-1);
  const [first] = last?.tokens.filter((t) => t.type !== "space" && t.type !== "newline") ?? [];
  return (
    last !== undefined &&
    !last.assigns &&
    !["•show", "•out", "•exit"].includes(plain(first?.text ?? ""))
  );
}

async function start(outputs: OutputDecl[]) {
  const engine = await loadEngine();
  serve({
    name: "bqn",
    version: __CBQN_VERSION__,
    outputs,
    produce: {
      run: async ({ document, context, firstLine, emit, stdin, argv }) => {
        const before = context
          .filter((c) => c.role === "prelude" || c.role === "setup")
          .map((c) => c.text.replace(/\n?$/, "\n"))
          .join("");
        const others = before.split("\n").length - 1;
        const hidden = others + firstLine;
        const seen = document.text.split("\n").slice(firstLine).join("\n");
        /** CBQN counts lines from the first hidden one, the reader from the first they see. */
        const own = (text: string) =>
          text.replace(/^main\.bqn:(\d+):$/gm, (_, n: string) =>
            Number(n) > hidden ? `${FILE}:${Number(n) - hidden}:` : `setup.bqn:${n}:`,
          );

        let pending = { stream: "stdout", text: "" };
        // A program that never ends (the timeout) shows what it printed before, but for the end of
        // a burst: the first writes go at once, a later one only 40 ms after the last that went.
        let writes = 0;
        let flushed = 0;
        const flush = () => {
          if (pending.text === "") return;
          const { stream, text } = pending;
          emit([{ kind: "text/x-ansi", data: { stream, text } }]);
          pending = { stream, text: "" };
          flushed = performance.now();
        };
        const outcome = await engine.run(
          before + document.text,
          { argv: argv ?? [], stdin: stdin ?? "", show: shows(seen) },
          (stream, text) => {
            if (stream !== pending.stream) flush();
            pending = { stream, text: pending.text + text };
            if (writes++ < AT_ONCE || performance.now() - flushed > 40) flush();
          },
        );
        flush();
        if (outcome.failure) {
          const mark = diagnostic(outcome.failure, document.text, others, firstLine);
          return {
            status: "error",
            items: [
              stderr(own(outcome.failure.report)),
              ...(mark
                ? [{ kind: "application/vnd.playground.diagnostics+json", data: [mark] } as const]
                : []),
            ],
          };
        }
        if (outcome.exit)
          return { status: "error", items: [stderr(`exit status ${outcome.exit}\n`)] };
        return {
          status: "ok",
          items:
            outcome.value !== undefined
              ? [{ kind: "text/plain", data: `${tidy(outcome.value)}\n` }]
              : [],
        };
      },

      explain: async ({ document, context, firstLine }) => {
        const names = new Set<string>();
        const define = (text: string) => {
          for (const { defines } of statements(text)) for (const n of defines) names.add(plain(n));
        };
        for (const c of context) if (c.role === "prelude" || c.role === "setup") define(c.text);

        const drawings: string[] = [];
        const visible = document.text.split("\n").slice(0, firstLine).join("\n").length;
        for (const statement of statements(document.text)) {
          const first = statement.tokens.find((t) => t.type !== "space" && t.type !== "newline");
          if ((first?.start ?? 0) < visible) {
            for (const n of statement.defines) names.add(plain(n));
            continue;
          }
          const text = statement.tokens
            .map((t) => t.text)
            .join("")
            .trim();
          const result = await engine.explain(text, [...names]);
          if ("failure" in result)
            return {
              status: "error",
              items: [
                ...(drawings.length > 0
                  ? [{ kind: "text/plain", data: drawings.join("\n") } as const]
                  : []),
                stderr(result.failure.report),
              ],
            };
          drawings.push(tidy(result.drawing));
          for (const n of statement.defines) names.add(plain(n));
        }
        return { status: "ok", items: [{ kind: "text/plain", data: drawings.join("\n") }] };
      },
    },
  });
}

/** What CBQN draws, without the blanks it leaves at the right. */
const tidy = (drawn: string): string => drawn.replaceAll(/ +$/gm, "");

declare const __CBQN_VERSION__: string;

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<{ outputs: OutputDecl[] }>)
    .then((config) => start(config.outputs)),
);
