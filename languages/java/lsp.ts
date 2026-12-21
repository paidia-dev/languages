/**
 * The language worker of the Java package: javac's errors and warnings, with their ranges, as
 * the reader types. teavm-javac has no API for javac's trees and types yet (it is on that
 * project's roadmap), so hover and completion are not served.
 *
 * A change waits 200 ms for the next, and a check always takes the newest text. A classic worker
 * (a module worker made from a blob: URL does not start in Chromium inside the frame's opaque
 * origin); messages that arrive while the compiler loads wait (the framework's
 * docs/protocol.md §3.1).
 */
import { serve } from "@paidia/worker";
import { type Java, loadCompiler } from "./compiler.ts";
import { documentDiagnostics, sources } from "./sources.ts";

const DEBOUNCE_MS = 200;

function start(java: Java) {
  const newest = new Map<string, number>();
  serve({
    name: "java",
    diagnose: async (document) => {
      newest.set(document.uri, document.version);
      await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS));
      if (newest.get(document.uri) !== document.version) return [];
      const { files, diagnostics } = await java.compile(sources(document.text));
      return documentDiagnostics(diagnostics, files);
    },
  });
}

const scope = globalThis as unknown as {
  playground: { starting(promise: PromiseLike<unknown>): void };
};
scope.playground.starting(
  loadCompiler({ links: false }).then(async (java) => {
    // The first compile reads the class library: before the first document, not after it.
    await java.compile(sources("void main() {}\n"));
    start(java);
  }),
);
