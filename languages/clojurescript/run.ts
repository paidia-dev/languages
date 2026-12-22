/**
 * The run worker of the ClojureScript package: `run` compiles the program with ClojureScript's own
 * compiler and, if it has no error, runs it (./execute.ts). What it prints streams as
 * `text/x-ansi`, after the compiler's warnings on stderr; then comes the last form's value as the
 * REPL prints it (`text/plain`). An error ends the run with its message, its place and the calls it
 * came through on stderr, and a diagnostic.
 *
 * Nothing interrupts a program from outside, so one that never ends is the host's timeout, which
 * restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import type { Stream } from "../javascript/console.ts";
import { warmUp } from "../javascript/module.ts";
import { FILE, loadEngine, type Problem, SETUP } from "./engine.ts";
import { execute } from "./execute.ts";
import { diagnostic, report, told } from "./places.ts";

declare const __CLOJURESCRIPT_VERSION__: string;

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** How many lines are sent as they come, before they are gathered. */
const AT_ONCE = 100;

async function start(outputs: OutputDecl[]) {
  // Chromium's stacks have 10 lines otherwise, which a few lazy sequences fill.
  (Error as { stackTraceLimit?: number }).stackTraceLimit = 200;
  await warmUp();
  const engine = await loadEngine();
  serve({
    name: "clojurescript",
    version: __CLOJURESCRIPT_VERSION__,
    outputs,
    produce: {
      run: async ({ document, context, firstLine, emit, stdin, argv, signal }) => {
        const setup = context.filter((c) => c.role === "prelude" || c.role === "setup");
        let pending: { stream: Stream; text: string } = { stream: "stdout", text: "" };
        let lines = 0;
        let flushed = 0;
        const flush = () => {
          if (pending.text !== "") emit([{ kind: "text/x-ansi", data: pending }]);
          pending = { ...pending, text: "" };
          flushed = performance.now();
        };
        // A program that never ends shows what it printed before: the first lines go at once, and
        // only one that prints much has the rest sent every 40 ms.
        const print = (stream: Stream, text: string) => {
          if (stream !== pending.stream) flush();
          pending = { stream, text: pending.text + text };
          const due = text.endsWith("\n") && lines++ < AT_ONCE;
          if (due || performance.now() - flushed > 40) flush();
        };
        const failed = (text: string, problems: Problem[]) => {
          const marks = problems.flatMap((p) => diagnostic(p, document.text, firstLine) ?? []);
          const items: Item[] = [{ kind: "text/x-ansi", data: { stream: "stderr", text } }];
          if (marks.length > 0)
            items.push({ kind: "application/vnd.playground.diagnostics+json", data: marks });
          return { status: "error" as const, items };
        };

        const program = await engine.compile([
          ...setup.map(({ text }) => ({ file: SETUP, text, hidden: 0 })),
          { file: FILE, text: document.text, hidden: firstLine },
        ]);
        const errors = program.problems.filter((p) => p.severity === "error");
        for (const problem of program.problems)
          if (problem.severity === "warning") print("stderr", told(problem, firstLine));
        if (errors.length > 0) {
          flush();
          return failed(errors.map((e) => told(e, firstLine)).join(""), errors);
        }

        const { value, error } = await execute(program, {
          argv: argv ?? [],
          input: stdin ?? "",
          print,
          signal,
        });
        flush();
        if (error)
          return failed(
            report(error, firstLine),
            error.line === undefined ? [] : [{ severity: "error", ...error }],
          );
        return {
          status: "ok",
          items: typeof value === "string" ? [{ kind: "text/plain", data: `${value}\n` }] : [],
        };
      },
    },
  });
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<{ outputs: OutputDecl[] }>)
    .then((config) => start(config.outputs)),
);
