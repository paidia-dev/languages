/**
 * The run worker of the JavaScript package: serves the `run` output. TypeScript 6's
 * `transpileModule` (typescript.js, loaded as a script) reads the document for its syntax
 * errors and gives the module to run (./execute.ts: its output, its end, its workers). A
 * program that has a syntax error does not run: the status is `error` with its diagnostics.
 */
import type * as TS from "typescript";
import type { OutputDecl } from "@paidia/protocol";
import { type Diagnostic, serve } from "@paidia/worker";
import { inTurn } from "../in-turn.ts";
import { execute, streamer } from "./execute.ts";
import { type Import, type SiteModules, siteModules } from "./library.ts";
import { warmUp } from "./module.ts";
import { lineStarts, positionAt, shifted } from "./positions.ts";

importScripts("typescript.js");
const ts = (globalThis as unknown as { ts: typeof TS }).ts;

interface Config {
  outputs: OutputDecl[];
}

/** One program at a time: they print through the worker's one `console` (./execute.ts). */
const turn = inTurn();

function transpile(code: string) {
  const out = ts.transpileModule(code, {
    fileName: "main.js",
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2023,
      module: ts.ModuleKind.ESNext,
      allowJs: true,
      sourceMap: false,
    },
  });
  const starts = lineStarts(code);
  const diagnostics: Diagnostic[] = (out.diagnostics ?? [])
    .filter((d) => d.start !== undefined)
    .map((d) => ({
      range: {
        start: positionAt(starts, d.start ?? 0),
        end: positionAt(starts, (d.start ?? 0) + (d.length ?? 0)),
      },
      severity: d.category === ts.DiagnosticCategory.Error ? 1 : 2,
      source: "ts",
      code: d.code,
      message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
    }));
  return { js: out.outputText, diagnostics };
}

/** Where the module names those it imports, with `import(…)`. */
const importsOf = (js: string): Import[] =>
  ts.preProcessFile(js, true, false).importedFiles.map(({ fileName, pos, end }) => ({
    specifier: fileName,
    start: pos,
    // Without the quotes.
    end: end + 2,
  }));

async function start(config: Config, prelude: string, site: SiteModules) {
  await warmUp();
  serve({
    name: "javascript",
    version: ts.version,
    outputs: config.outputs,
    produce: {
      run: async ({ document, context, emit, signal }) => {
        // Hidden and visible context files come first, as one source: the
        // document's own lines are `skip` lines further down.
        const before = context.filter((c) => c.role === "prelude" || c.role === "setup");
        const prefix = before.map((c) => `${c.text}\n`).join("");
        const skip = prefix === "" ? 0 : prefix.split("\n").length - 1;
        const { js, diagnostics } = transpile(prefix + document.text);
        if (diagnostics.some((d) => d.severity === 1))
          return {
            status: "error",
            items: [
              {
                kind: "application/vnd.playground.diagnostics+json",
                data: shifted(diagnostics, skip),
              },
            ],
          };
        const out = streamer(emit);
        const program = { js, imports: importsOf(js) };
        const ok = await turn(signal, () => execute(program, out.print, signal, prelude, site));
        out.flush();
        return ok ? "ok" : "error";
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
    siteModules(),
  ]).then(([config, prelude, site]) => start(config, prelude, site)),
);
