/**
 * Loads what both workers run on: Agda's WebAssembly module and the bundled
 * part of the standard library (stdlib.bin, ./stdlib.ts). The workers are
 * classic scripts that read these from the package through the world's
 * `fetch` (the framework's docs/protocol.md §3.1).
 */
import { type Files, runAgda, unpackFiles } from "./engine.ts";

export interface Agda {
  module: WebAssembly.Module;
  std: Files;
}

async function loadModule(path: string): Promise<WebAssembly.Module> {
  try {
    return await WebAssembly.compileStreaming(fetch(path));
  } catch {
    // Served with another type than application/wasm: compile the bytes.
    return WebAssembly.compile(await (await fetch(path)).arrayBuffer());
  }
}

export async function loadAgda(): Promise<Agda> {
  const [module, std] = await Promise.all([
    loadModule("agda.wasm"),
    fetch("stdlib.bin")
      .then((r) => r.arrayBuffer())
      .then((b) => unpackFiles(new Uint8Array(b))),
  ]);
  return { module, std };
}

/** `runAgda` on what was loaded. */
export function run(agda: Agda, text: string, make: Parameters<typeof runAgda>[3]) {
  return runAgda(agda.module, agda.std, text, make);
}
