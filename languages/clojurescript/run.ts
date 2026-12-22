/**
 * The run worker of the ClojureScript package: `run` compiles the program with ClojureScript's own
 * compiler and, if it has no error, runs it in a worker of its own (./execute.ts). What it prints
 * streams as `text/x-ansi`, after the compiler's warnings on stderr; then comes the last form's
 * value as the REPL prints it (`text/plain`). An error ends the run with its message, its place and
 * the calls it came through on stderr, and a diagnostic.
 *
 * A program that never ends is stopped with its worker, on Stop or at the host's limit (the
 * framework's docs/protocol.md §4.4). A macro that never ends is not, for it runs in this one: the
 * host restarts it.
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import type { Stream } from "../javascript/console.ts";
import { FILE, loadEngine, type Problem, SETUP } from "./engine.ts";
import { loadExecute } from "./execute.ts";
import { diagnostic, ownLines, report, told } from "./places.ts";

declare const __CLOJURESCRIPT_VERSION__: string;

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** How many lines are sent as they come, before they are gathered. */
const AT_ONCE = 100;

async function start(outputs: OutputDecl[]) {
  const [execute, engine] = await Promise.all([loadExecute(), loadEngine()]);
  serve({
    name: "clojurescript",
    version: __CLOJURESCRIPT_VERSION__,
    outputs,
    produce: {
      run: async ({ document, context, firstLine, emit, stdin, argv, signal }) => {
        const setup = context.filter((c) => c.role === "prelude" || c.role === "setup");
        let pending: { stream: Stream; text: string } = { stream: "stdout", text: "" };
        let lines = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const flush = () => {
          clearTimeout(timer);
          timer = undefined;
          // A stopped run takes no more.
          if (pending.text !== "" && !signal.aborted)
            emit([{ kind: "text/x-ansi", data: pending }]);
          pending = { ...pending, text: "" };
        };
        const print = (stream: Stream, text: string) => {
          if (stream !== pending.stream) flush();
          pending = { stream, text: pending.text + text };
          if (text.endsWith("\n") && lines++ < AT_ONCE) flush();
          else timer ??= setTimeout(flush, 40);
        };
        const failed = (text: string, problems: Problem[]) => {
          const marks = problems.flatMap((p) => diagnostic(p, document.text, firstLine) ?? []);
          // The `id` keeps it apart from what the program wrote to stderr.
          const items: Item[] = [
            { kind: "text/x-ansi", id: "end", data: { stream: "stderr", text } },
          ];
          if (marks.length > 0)
            items.push({ kind: "application/vnd.playground.diagnostics+json", data: marks });
          return { status: "error" as const, items };
        };

        // The next run's, once this one has answered.
        const renew = () => setTimeout(() => engine.renew());
        const program = await engine.compile(
          [
            ...setup.map(({ text }) => ({ file: SETUP, text, hidden: 0 })),
            { file: FILE, text: document.text, hidden: firstLine },
          ],
          (text) => print("stderr", text),
        );
        const problems = program.problems.map((p) => ownLines(p, firstLine));
        const errors = problems.filter((p) => p.severity === "error");
        for (const problem of problems)
          if (problem.severity === "warning") print("stderr", told(problem, firstLine));
        if (errors.length > 0) {
          flush();
          renew();
          return failed(errors.map((e) => told(e, firstLine)).join(""), errors);
        }

        const { value, error } = await execute(program, {
          argv: argv ?? [],
          input: stdin ?? "",
          print,
          signal,
        }).finally(renew);
        flush();
        if (error)
          return failed(
            report(error, firstLine),
            error.line === undefined ? [] : [{ severity: "error", ...error }],
          );
        // The last form is a hidden one if the reader's text has none.
        const last = program.units.at(-1);
        const own = last?.file === FILE && (last.line ?? 1) > 0;
        return {
          status: "ok",
          items:
            own && typeof value === "string" ? [{ kind: "text/plain", data: `${value}\n` }] : [],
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
