/**
 * The run worker of the Scala package: serves the `run` output. The fork's compiler
 * (./compiler.ts) compiles the document to Scala.js's IR, links it with the Scala and Scala.js
 * libraries to JavaScript in the same WebAssembly module, and imports the result from a blob:
 * URL, so the package needs policy `wasm`, not `eval`. The entry point is a `@main` method or an
 * `object` with `main`; a program with several needs one named `Main`.
 *
 * What the program prints (`println`, `Console.err`) comes when it ends, as `text/x-ansi`. A
 * compile error ends with status `error` and the compiler's diagnostics; an uncaught exception
 * with what the program printed before it and the exception, worded as the JVM does, on stderr.
 * The run has no standard input: reading it ends the run with a line
 * that says so. A program that never ends is the host's timeout, which restarts the worker (the
 * framework's docs/protocol.md §4.4).
 */
import type { Item } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { load, type Scala } from "./compiler.ts";
import { explain, loadSite, type Site } from "./site.ts";
import { documentDiagnostics, MAIN, sources } from "./sources.ts";

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";
const ORIGIN = { line: 0, character: 0 };

function start(scala: Scala, { libraries, own }: Site) {
  serve({
    name: "scala",
    version: scala.version,
    outputs: [
      {
        id: "run",
        title: "Output",
        triggers: ["run"],
        kinds: ["text/x-ansi", DIAGNOSTICS],
        timeoutMs: 180_000,
      },
    ],
    // They share the compiler, which takes one program at a time.
    inTurn: ["run"],
    produce: {
      run: async ({ document, context, emit }) => {
        const hidden = context.filter((c) => c.role === "prelude" || c.role === "setup");
        const print = (text: string) =>
          emit([{ kind: "text/x-ansi", data: { stream: "stdout", text } }]);
        const ran = await scala.run(sources(document.text, own, hidden), async () => null, print);
        const items: Item[] = [];
        const diagnostics = explain(
          documentDiagnostics(ran.diagnostics, own),
          document.text,
          libraries,
        );
        if (ran.exception !== undefined)
          items.push({
            kind: "text/x-ansi",
            data: { stream: "stderr", text: `Exception in thread "main" ${ran.exception}\n` },
          });
        else if (!ran.ok && !diagnostics.some((d) => d.severity === 1))
          // A failure without a place: no entry point, or the compiler's crash.
          diagnostics.push({
            range: { start: ORIGIN, end: ORIGIN },
            severity: 1,
            source: "scala",
            message: ran.output.trim() || `${MAIN} did not run.`,
          });
        if (ran.starved)
          items.push({
            kind: "text/x-ansi",
            data: {
              stream: "stderr",
              text: "The program reads standard input, which this playground does not give.\n",
            },
          });
        if (diagnostics.length > 0) items.push({ kind: DIAGNOSTICS, data: diagnostics });
        return { status: ran.ok && !ran.starved ? "ok" : "error", items };
      },
    },
  });
}

const scope = globalThis as unknown as {
  playground: { starting(promise: PromiseLike<unknown>): void };
};
scope.playground.starting(
  loadSite().then(async (site) => start(await load(site.types, site.code), site)),
);
