/**
 * The language worker of the Erlang package, on either virtual machine (lsp-beam.ts,
 * lsp-atomvm.ts): OTP's own compiler checks the text as it changes, so an error or a warning
 * is the one a run would give. Hover and completion come from OTP's documentation and the
 * text (docs.ts). It never loads the reader's module.
 *
 * The same virtual machine as the outputs', so that a page downloads one.
 */
import { serve } from "@paidia/worker";
import { completion, type Docs, hover } from "./docs.ts";
import { type Machine, world } from "./machine.ts";
import { checker, placed } from "./output.ts";
import { FILE } from "./places.ts";

async function serveEditor(startMachine: () => Promise<Machine>): Promise<void> {
  const [machine, docs, { version }] = await Promise.all([
    startMachine(),
    fetch("docs.json").then((r) => r.json() as Promise<Docs>),
    fetch("config.json").then((r) => r.json() as Promise<{ version: string }>),
  ]);
  const ask = checker(startMachine, machine);
  serve({
    name: "erlang",
    version,
    capabilities: { completionProvider: { triggerCharacters: [":", "#", "?", "-"] } },
    diagnose: async ({ text }) => {
      const { diagnostics } = await ask({ do: "check", text, file: FILE });
      return placed(diagnostics ?? [], text, "erlang");
    },
    hover: (document, position) => hover(docs, document.text, position),
    completion: (document, position) => completion(docs, document.text, position),
  });
}

/** The worker is ready once its virtual machine is. */
export function start(startMachine: () => Promise<Machine>): void {
  world.starting(serveEditor(startMachine));
}
