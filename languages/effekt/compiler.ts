/**
 * The compiler worker of the Effekt package: serves the `run` output. It
 * type-checks the document with Effekt's own compiler (the Scala.js build,
 * ./engine.ts), compiles it for the `js-web` backend and runs the JavaScript
 * (./run.ts). A classic worker (a module worker made from a blob: URL does
 * not start in Chromium inside the frame's opaque origin): it loads the
 * compiler first, and the messages that arrive meanwhile wait for its
 * listener (the framework's docs/protocol.md §3.1).
 *
 * A run is as long as the compiler takes, which is slow in JavaScript where
 * overloads abound (each is tried, and a type error lists them all). A
 * compile cannot be interrupted; the host's timeout restarts the worker
 * (the framework's docs/protocol.md §4.4). The standard library is checked once, by the first
 * run, and kept.
 */
import type { Diagnostic as Reported, Item, OutputDecl } from "@code-playgrounds/protocol";
import { serve } from "@code-playgrounds/worker";
import {
  compileErrors,
  type Diagnostic,
  messageOf,
  type Engine,
  load,
  MAIN,
  ORIGIN,
  writeMain,
} from "./engine.ts";
import { evaluate } from "./run.ts";

const OUTPUTS: OutputDecl[] = [
  {
    id: "run",
    title: "Output",
    triggers: ["run"],
    kinds: ["text/x-ansi", "application/vnd.playground.diagnostics+json"],
    timeoutMs: 120_000,
  },
];

/** A diagnostic of the compiler's, in the document (`skip` lines of context precede it). */
function shift(d: Diagnostic, skip: number): Reported {
  const start = {
    line: Math.max(0, d.range.start.line - skip),
    character: d.range.start.character,
  };
  const end = { line: Math.max(0, d.range.end.line - skip), character: d.range.end.character };
  return {
    range: { start, end },
    severity: d.severity ?? 1,
    source: "effekt",
    message: d.message,
  };
}

function start(engine: Engine) {
  const { compiler } = engine;
  serve({
    name: "effekt",
    version: engine.version,
    outputs: OUTPUTS,
    produce: {
      run: async ({ document, context, emit }) => {
        // Hidden and visible context files come first, as one source: the
        // document's own lines are `skip` lines further down.
        const before = context.filter((c) => c.role === "prelude" || c.role === "setup");
        const prefix = before.map((c) => `${c.text}\n`).join("");
        const skip = prefix === "" ? 0 : prefix.split("\n").length - 1;

        const diagnostics: Reported[] = [];
        const finish = (ok: boolean) => {
          const items: Item[] =
            diagnostics.length === 0
              ? []
              : [{ kind: "application/vnd.playground.diagnostics+json", data: diagnostics }];
          return { status: ok ? ("ok" as const) : ("error" as const), items };
        };
        const fail = (message: string) => {
          diagnostics.push({
            range: { start: ORIGIN, end: ORIGIN },
            severity: 1,
            source: "effekt",
            message,
          });
          return finish(false);
        };

        let checked: Diagnostic[];
        try {
          writeMain(compiler, prefix + document.text);
          checked = Array.from(compiler.typecheck(MAIN));
        } catch (error) {
          return fail(`compiler error: ${messageOf(error)}`);
        }
        diagnostics.push(...checked.map((d) => shift(d, skip)));
        if (checked.some((d) => d.severity === undefined || d.severity === 1)) return finish(false);

        let program: string;
        try {
          program = compiler.readFile(compiler.compileFile(MAIN));
        } catch (error) {
          // Errors past the type checker (a missing `main', say) come as one text.
          const errors = compileErrors(error instanceof Error ? error.message : String(error));
          diagnostics.push(...errors.map((d) => shift(d, skip)));
          return finish(false);
        }

        let pending = "";
        let flushed = performance.now();
        const flush = () => {
          if (pending === "") return;
          const item: Item = { kind: "text/x-ansi", data: { stream: "stdout", text: pending } };
          pending = "";
          flushed = performance.now();
          emit([item]);
        };
        try {
          await evaluate(program, (text) => {
            pending += text;
            if (performance.now() - flushed > 40) flush();
          });
        } catch (error) {
          flush();
          return fail(`runtime error: ${messageOf(error)}`);
        }
        flush();
        return finish(true);
      },
    },
  });
}

const scope = globalThis as unknown as {
  playground: { starting(promise: PromiseLike<unknown>): void };
};
scope.playground.starting(load().then(start));
