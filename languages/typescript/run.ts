/**
 * The run worker of the TypeScript package: serves the `run` output and the `js` output (the
 * transpiled program). TypeScript 7's `transpileModule` (./tsc.ts) turns the document into an
 * ES module; the run is JavaScript's (../javascript/execute.ts: its output, its end, its
 * workers). A program that has a syntax error does not run: the status is `error` with its
 * diagnostics. Types are the language worker's: `transpileModule` reports syntax only.
 */
import type { OutputDecl } from "@paidia/protocol";
import { type Diagnostic, serve } from "@paidia/worker";
import { inTurn } from "../in-turn.ts";
import { execute, streamer } from "../javascript/execute.ts";
import { warmUp } from "../javascript/module.ts";
import { shifted } from "../javascript/positions.ts";
import { COMPILER_OPTIONS, type Compiler, startCompiler, toDiagnostic, version } from "./tsc.ts";

interface Config {
  outputs: OutputDecl[];
}

/** One program at a time: they print through the worker's one `console` (../javascript/execute.ts). */
const turn = inTurn();

/** The document as JavaScript, and its syntax errors. */
function transpile({ api }: Compiler, code: string) {
  const { noEmit: _, ...compilerOptions } = COMPILER_OPTIONS;
  const out = api.transpileModule(code, {
    fileName: "/main.ts",
    reportDiagnostics: true,
    compilerOptions,
  });
  const diagnostics = (out.diagnostics ?? []).map(toDiagnostic);
  return { js: out.outputText, diagnostics };
}

const failed = (diagnostics: Diagnostic[]) => ({
  status: "error" as const,
  items: [{ kind: "application/vnd.playground.diagnostics+json", data: diagnostics }],
});

async function start(config: Config, prelude: string, compiler: Compiler) {
  await warmUp();
  serve({
    name: "typescript",
    version,
    outputs: config.outputs,
    produce: {
      run: async ({ document, context, emit, signal }) => {
        // Hidden and visible context files come first, as one source: the
        // document's own lines are `skip` lines further down.
        const before = context.filter((c) => c.role === "prelude" || c.role === "setup");
        const prefix = before.map((c) => `${c.text}\n`).join("");
        const skip = prefix === "" ? 0 : prefix.split("\n").length - 1;
        const { js, diagnostics } = transpile(compiler, prefix + document.text);
        if (diagnostics.some((d) => d.severity === 1)) return failed(shifted(diagnostics, skip));
        const out = streamer(emit);
        const ok = await turn(signal, () => execute(js, out.print, signal, prelude));
        out.flush();
        return ok ? "ok" : "error";
      },
      js: ({ document }) => {
        const { js, diagnostics } = transpile(compiler, document.text);
        if (diagnostics.some((d) => d.severity === 1)) return failed(diagnostics);
        return {
          status: "ok",
          items: [
            {
              kind: "application/vnd.playground.code+json",
              data: { language: "javascript", text: js },
            },
          ],
        };
      },
    },
  });
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;
world.starting(
  Promise.all([
    fetch("config.json").then((r) => r.json() as Promise<Config>),
    fetch("worker-prelude.js").then((r) => r.text()),
    startCompiler(),
  ]).then(([config, prelude, compiler]) => start(config, prelude, compiler)),
);
