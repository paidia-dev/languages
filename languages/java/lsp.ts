/**
 * The language worker of the Java package: javac's errors and warnings, with their ranges, as
 * the reader types. teavm-javac has no API for javac's trees and types yet (it is on that
 * project's roadmap), so hover is not served, and completion is of the names of classes and what
 * follows one, from a list (../class-names.ts), which comes with the first request.
 *
 * A change waits 200 ms for the next, and a check always takes the newest text. A classic worker
 * (a module worker made from a blob: URL does not start in Chromium inside the frame's opaque
 * origin); messages that arrive while the compiler loads wait (the framework's
 * docs/protocol.md §3.1).
 */
import { serve, type Server } from "@paidia/worker";
import { completer } from "../class-names.ts";
import { type Java, loadCompiler } from "./compiler.ts";
import { documentDiagnostics, sources, VISIBLE } from "./sources.ts";

const DEBOUNCE_MS = 200;

function start(java: Java): Server {
  const newest = new Map<string, number>();
  return {
    name: "java",
    capabilities: { completionProvider: { triggerCharacters: ["."] } },
    ...completer(VISIBLE),
    diagnose: async (document) => {
      newest.set(document.uri, document.version);
      await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS));
      if (newest.get(document.uri) !== document.version) return [];
      const { files, diagnostics } = await java.compile(sources(document.text));
      return documentDiagnostics(diagnostics, files);
    },
  };
}

serve(
  loadCompiler({ links: false }).then(async (java) => {
    // The first compile reads the class library: before the first document, not after it.
    await java.compile(sources("void main() {}\n"));
    return start(java);
  }),
);
