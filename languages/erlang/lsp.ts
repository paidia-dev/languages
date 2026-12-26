/**
 * The language worker of the Erlang package, on either virtual machine (lsp-beam.ts,
 * lsp-atomvm.ts): OTP's own compiler checks the text as it changes, so an error or a warning
 * is the one a run would give. Hover, completion and definitions come from OTP's documentation
 * and the text (docs.ts). It never loads the reader's module.
 *
 * The same virtual machine as the outputs', so that a page downloads one.
 */
import { serve, type Server } from "@paidia/worker";
import { completion, definition, type Docs, hover } from "./docs.ts";
import type { Machine } from "./machine.ts";
import { checker, placed } from "./output.ts";
import { FILE } from "./places.ts";

async function serveEditor(startMachine: () => Promise<Machine>): Promise<Server> {
  const [machine, docs, { version }] = await Promise.all([
    startMachine(),
    fetch("docs.json").then((r) => r.json() as Promise<Docs>),
    fetch("config.json").then((r) => r.json() as Promise<{ version: string }>),
  ]);
  const ask = checker(startMachine, machine);
  return {
    name: "erlang",
    version,
    capabilities: { completionProvider: { triggerCharacters: [":", "#", "?", "-"] } },
    diagnose: async ({ text }) => {
      const { diagnostics } = await ask({ do: "check", text, file: FILE });
      return placed(diagnostics ?? [], { text, firstLine: 0 }, "erlang");
    },
    hover: (document, position) => hover(docs, document.text, position),
    completion: (document, position) => completion(docs, document.text, position),
    requests: {
      "textDocument/definition": ({ position }, _, document) => definition(document, position),
    },
  };
}

/** The worker is ready once its virtual machine is. */
export function start(startMachine: () => Promise<Machine>): void {
  serve(serveEditor(startMachine));
}
