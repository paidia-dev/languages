/**
 * The language worker of the Scala package: diagnostics from the Scala 3 compiler itself (the
 * fork's WebAssembly build, ./compiler.ts), which compiles the document after each change and
 * gives its errors and warnings with their ranges. The fork offers no hover and no completion
 * (Metals and the presentation compiler are not built for the browser), so neither is served.
 *
 * A compile takes about half a second once the compiler is warm, the first one several seconds
 * (the class path is read): a change waits 300 ms for the next, and a check always takes the
 * newest text. A classic worker (a module worker made from a blob: URL does not start in
 * Chromium inside the frame's opaque origin); the messages that arrive while the compiler loads
 * wait for its listener (the framework's docs/protocol.md §3.1).
 */
import { serve } from "@paidia/worker";
import { load, type Scala } from "./compiler.ts";
import { explain, loadSite, type Site } from "./site.ts";
import { documentDiagnostics, sources } from "./sources.ts";

const DEBOUNCE_MS = 300;

function start(scala: Scala, { libraries, own }: Site) {
  const newest = new Map<string, number>();
  serve({
    name: "scala",
    version: scala.version,
    diagnose: async (document) => {
      newest.set(document.uri, document.version);
      await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS));
      if (newest.get(document.uri) !== document.version) return [];
      const compiled = await scala.compile(sources(document.text, own));
      return explain(documentDiagnostics(compiled.diagnostics, own), document.text, libraries);
    },
  });
}

const scope = globalThis as unknown as {
  playground: { starting(promise: PromiseLike<unknown>): void };
};
scope.playground.starting(
  loadSite().then(async (site) => {
    const scala = await load(site.types);
    // The first compile reads the class path: before the first document, not after it.
    await scala.compile(sources("object Warm\n", site.own));
    start(scala, site);
  }),
);
