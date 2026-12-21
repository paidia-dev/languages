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
import type { Diagnostic, Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { FILE, type Failure, loadEngine } from "./engine.ts";
import { rangeOf } from "./places.ts";
import { plain, statements } from "./tokens.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

const stderr = (text: string): Item => ({ kind: "text/x-ansi", data: { stream: "stderr", text } });

/** The error at the innermost place in the reader's own text; `hidden` lines come before it. */
function diagnostics(failure: Failure, text: string, hidden: number): Item[] {
  const range = failure.places.map((p) => rangeOf(p, text, hidden)).find((r) => r !== undefined);
  const data: Diagnostic[] = [
    {
      range: range ?? { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
      severity: 1,
      source: "bqn",
      message: failure.message,
    },
  ];
  return [{ kind: "application/vnd.playground.diagnostics+json", data }];
}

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
      run: async ({ document, context, emit, stdin, argv }) => {
        const before = context
          .filter((c) => c.role === "prelude" || c.role === "setup")
          .map((c) => c.text.replace(/\n?$/, "\n"))
          .join("");
        const hidden = before.split("\n").length - 1;
        /** CBQN counts lines from the first hidden one. */
        const own = (text: string) =>
          text.replace(/^main\.bqn:(\d+):$/gm, (_, n: string) =>
            Number(n) > hidden ? `${FILE}:${Number(n) - hidden}:` : `setup:${n}:`,
          );

        let pending = { stream: "stdout", text: "" };
        // Output is sent at most every 40 ms, but the first write at once: a
        // program that then never ends (the timeout) still shows it.
        let flushed = Number.NEGATIVE_INFINITY;
        const flush = () => {
          if (pending.text === "") return;
          const { stream, text } = pending;
          emit([
            stream === "stderr"
              ? stderr(hidden === 0 ? text : own(text))
              : { kind: "text/x-ansi", data: { stream: "stdout", text } },
          ]);
          pending = { stream, text: "" };
          flushed = performance.now();
        };
        const outcome = await engine.run(
          before + document.text,
          argv ?? [],
          stdin ?? "",
          (stream, text) => {
            if (stream !== pending.stream) flush();
            pending = { stream, text: pending.text + text };
            if (performance.now() - flushed > 40) flush();
          },
        );
        flush();
        if (outcome.failure)
          return { status: "error", items: diagnostics(outcome.failure, document.text, hidden) };
        if (outcome.exit)
          return { status: "error", items: [stderr(`exit status ${outcome.exit}\n`)] };
        return {
          status: "ok",
          items:
            outcome.value !== undefined && shows(document.text)
              ? [{ kind: "text/plain", data: `${tidy(outcome.value)}\n` }]
              : [],
        };
      },

      explain: async ({ document, context }) => {
        const names = new Set<string>();
        const define = (text: string) => {
          for (const { defines } of statements(text)) for (const n of defines) names.add(plain(n));
        };
        for (const c of context) if (c.role === "prelude" || c.role === "setup") define(c.text);

        const drawings: string[] = [];
        for (const statement of statements(document.text)) {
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
