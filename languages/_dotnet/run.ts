/**
 * The run worker of the .NET packages (C#, F#): `run`, the instructions the compiler made (`il`), and
 * F#'s inferred types (`types`).
 *
 * `run` compiles the document as `dotnet run` does, in a .NET runtime that stays (./compiler.ts), and
 * starts the program in another, in a worker of its own (./execute.ts). The reader's text is the
 * program's standard input, their arguments its arguments. The compiler's warnings about the reader's
 * lines come first, by their place, on standard error, and as diagnostics at the end.
 */
import {
  type Diagnostic,
  type ProduceContext,
  type Produced,
  serve,
  type Server,
} from "@paidia/worker";
import { Compiler, Stopped, stoppedAt } from "./compiler.ts";
import { loadExecute } from "./execute.ts";
import { type Config, compilerFiles, json, library, references, runtime } from "./files.ts";
import { uncaught, warningLine } from "./messages.ts";

const CODE = "application/vnd.playground.code+json";
const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

type Listing =
  | { ok: true; text: string; mappings: unknown[] }
  | { ok: false; diagnostics: Diagnostic[] };

const refused = (found: Diagnostic[]): Produced => ({
  status: "error",
  items: [{ kind: DIAGNOSTICS, data: found.filter((one) => one.severity === 1) }],
});

async function start(): Promise<Server> {
  const [
    { language, version },
    native,
    files,
    assemblies,
    { references: known, libraries },
    execute,
  ] = await Promise.all([
    json<Config>("config.json"),
    runtime(),
    compilerFiles(),
    library(),
    references(),
    loadExecute(),
  ]);
  const compiler = new Compiler({ native, files, references: known });
  const icu = assemblies.get("icudt.dat");
  assemblies.delete("icudt.dat");
  for (const [name, bytes] of libraries) assemblies.set(name, bytes);

  /** Says of a text the compiler ended on what it is. */
  const asked =
    (produce: (context: ProduceContext) => Promise<Produced>) =>
    async (context: ProduceContext): Promise<Produced> => {
      try {
        return await produce(context);
      } catch (error) {
        if (!(error instanceof Stopped)) throw error;
        return refused([stoppedAt(context.document.firstLine, error, language)]);
      }
    };

  return {
    name: language,
    version,
    sideBySide: ["run", "il", "types"],
    produce: {
      run: asked(async (context) => {
        const { document, stdin, argv } = context;
        const compiled = await compiler.compile(document.text, document.firstLine);
        if (!compiled.ok) return refused(compiled.diagnostics);
        const { image, symbols } = compiled.program;
        const warnings = compiled.diagnostics
          .filter(({ severity, range }) => severity === 2 && range.start.line >= document.firstLine)
          .sort(
            ({ range: { start: a } }, { range: { start: b } }) =>
              a.line - b.line || a.character - b.character,
          );
        if (warnings.length > 0) {
          const text = warnings.map((one) => warningLine(one, document.firstLine)).join("");
          context.emit([{ kind: "text/x-ansi", data: { stream: "stderr", text } }]);
        }
        const files = {
          native,
          icu,
          assemblies: new Map([...assemblies, ["Program.dll", image]]),
        };
        const { code, errors } = await execute(
          { files, symbols, argv: argv ?? [], input: stdin ?? "" },
          context,
        );
        const place = code !== 0 && uncaught(errors, document.text, document.firstLine);
        const found = [...warnings, ...(place ? [{ ...place, source: language }] : [])];
        return {
          status: code === 0 ? "ok" : "error",
          items: found.length > 0 ? [{ kind: DIAGNOSTICS, data: found }] : [],
        };
      }),

      il: asked(async ({ document: { text: code, firstLine } }) => {
        const listing = await compiler.ask<Listing>("Listing", code, firstLine);
        if (!listing.ok) return refused(listing.diagnostics);
        const { text, mappings } = listing;
        return {
          status: "ok",
          items: [{ kind: CODE, data: { language: "text", text, mappings } }],
        };
      }),

      types: asked(async ({ document }) => {
        const text = await compiler.ask<string | null>("Types", document.text);
        if (text === null) return refused(await compiler.ask("Diagnose", document.text));
        return { status: "ok", items: [{ kind: CODE, data: { language, text } }] };
      }),
    },
  };
}

serve(start());
