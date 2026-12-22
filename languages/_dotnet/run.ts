/**
 * The run worker of the .NET packages (C#, F#): `run`, the instructions the compiler made (`il`), and
 * F#'s inferred types (`types`).
 *
 * `run` compiles the document as `dotnet run` does, in a .NET runtime that stays (./compiler.ts), and
 * starts the program in another, in a worker of its own (./execute.ts). The reader's text is the
 * program's standard input, their arguments its arguments.
 */
import { type Diagnostic, type Produced, type ProduceContext, serve } from "@paidia/worker";
import { Compiler, Stopped, stoppedAt } from "./compiler.ts";
import { loadExecute } from "./execute.ts";
import { type Config, compilerFiles, json, library, references, runtime } from "./files.ts";
import { uncaught } from "./messages.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

const CODE = "application/vnd.playground.code+json";
const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

type Listing =
  | { ok: true; text: string; mappings: unknown[] }
  | { ok: false; diagnostics: Diagnostic[] };

const refused = (found: Diagnostic[]): Produced => ({
  status: "error",
  items: [{ kind: DIAGNOSTICS, data: found.filter((one) => one.severity === 1) }],
});

async function start() {
  const [
    { language, version, outputs },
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
        return refused([stoppedAt(context.firstLine, error, language)]);
      }
    };

  serve({
    name: language,
    version,
    outputs,
    produce: {
      run: asked(async (context) => {
        const { document, stdin, argv, firstLine } = context;
        const compiled = await compiler.compile(document.text, firstLine);
        if (!compiled.ok) return refused(compiled.diagnostics);
        const { image, symbols } = compiled.program;
        const files = {
          native,
          icu,
          assemblies: new Map([...assemblies, ["Program.dll", image]]),
        };
        const { code, errors } = await execute(
          { files, symbols, argv: argv ?? [], input: stdin ?? "" },
          context,
        );
        if (code === 0) return "ok";
        const place = uncaught(errors, document.text, firstLine);
        const items = place ? [{ kind: DIAGNOSTICS, data: [{ ...place, source: language }] }] : [];
        return { status: "error", items };
      }),

      il: asked(async ({ document, firstLine }) => {
        const listing = await compiler.ask<Listing>("Listing", document.text, firstLine);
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
  });
}

world.starting(start());
