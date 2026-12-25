/**
 * The run worker of the Scala package: serves the `run` output. The fork's compiler
 * (./compiler.ts) compiles the document to Scala.js's IR, links it with the Scala and Scala.js
 * libraries to JavaScript in the same WebAssembly module, and imports the result from a blob:
 * URL, so the package needs policy `wasm`, not `eval`. The entry point is a `@main` method, which
 * gets the reader's arguments, or an `object` with `main`; a program with several needs one named
 * `Main`.
 *
 * What the program prints comes as it prints it, as `text/x-ansi`, on its own stream. A compile error
 * ends with status `error` and the compiler's diagnostics; so does a class of Java's that Scala.js
 * lacks, which the linker finds; an uncaught exception with its text on stderr, worded as the JVM
 * does, and a diagnostic at the document's line (./places.ts). The run has no standard input: reading
 * it ends the run with a line that says so. A program that never ends is the host's timeout, which
 * restarts the worker (the framework's docs/protocol.md §4.4).
 */
import type { Item } from "@paidia/protocol";
import { serve, type Server } from "@paidia/worker";
import { load, type Scala } from "./compiler.ts";
import { frames, lineIn } from "./places.ts";
import { explain, loadSite, type Site } from "./site.ts";
import { documentDiagnostics, lineRange, MAIN, sources, thrownText, unlinked } from "./sources.ts";

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";
const ORIGIN = { line: 0, character: 0 };

// Enough to reach the program from inside the library, and from a stack that ran over.
Error.stackTraceLimit = 100;

function start(scala: Scala, { libraries, own }: Site): Server {
  return {
    name: "scala",
    version: scala.version,
    produce: {
      run: async ({ document, print, argv }) => {
        const { text } = document;
        const ran = await scala.run(sources(text, own), argv ?? [], async () => null, print);
        const items: Item[] = [];
        // The `id` keeps it apart from what the program wrote to stderr.
        const say = (text: string) =>
          items.push({ kind: "text/x-ansi", id: "end", data: { stream: "stderr", text } });
        const diagnostics = explain(documentDiagnostics(ran.diagnostics, own), text, libraries);
        if (ran.thrown) {
          const { stack, module, sourceMap } = ran.thrown;
          const said = thrownText(ran.thrown.text);
          say(`Exception in thread "main" ${said}\n`);
          const line = lineIn(MAIN, frames(stack, module), sourceMap);
          if (line !== undefined)
            diagnostics.push({
              range: lineRange(text, line),
              severity: 1,
              source: "scala",
              message: said,
            });
        } else if (ran.starved)
          say("The program reads standard input, which this playground does not give.\n");
        else if (ran.missing.length > 0) diagnostics.push(...unlinked(ran.missing, text));
        else if (!ran.ok && !diagnostics.some((d) => d.severity === 1))
          // A failure without a place: no entry point, or the compiler's crash.
          diagnostics.push({
            range: { start: ORIGIN, end: ORIGIN },
            severity: 1,
            source: "scala",
            message: ran.output.trim() || `${MAIN} did not run.`,
          });
        if (diagnostics.length > 0) items.push({ kind: DIAGNOSTICS, data: diagnostics });
        return { status: ran.ok ? "ok" : "error", items };
      },
    },
  };
}

serve(loadSite().then(async (site) => start(await load(site.types, site.code), site)));
