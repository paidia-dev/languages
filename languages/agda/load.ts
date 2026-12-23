/**
 * Loads what both workers run on: Agda's WebAssembly module and the bundled
 * part of the standard library (stdlib.bin, ./stdlib.ts). The workers are
 * classic scripts that read these from the package through the world's
 * `fetch` (the framework's docs/protocol.md §3.1).
 */
import { type Files, runAgda, unpackFiles } from "./engine.ts";

export interface Agda {
  module: WebAssembly.Module;
  /** The standard library: empty until a text imports from it (`run`). */
  std: Files;
  loading?: Promise<void> | undefined;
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
  return { module: await loadModule("agda.wasm"), std: new Map() };
}

/**
 * A module the text imports that Agda does not have built in. Comments are left out: `{- -}` (not
 * nested) and `--` to the line's end.
 */
const needsLibrary = (text: string) =>
  [
    ...text
      .replace(/\{-[\s\S]*?-\}/g, "")
      .replace(/(?:^|\s)--(?:\s.*|$)/gm, "")
      .matchAll(/\bimport\s+([^\s;(){}]+)/g),
  ].some(([, name]) => !/^Agda\.(?:Builtin|Primitive)\b/.test(name ?? ""));

/**
 * Runs Agda on a text. The standard library (stdlib.bin, 16.6 MB by default) is fetched when the text
 * first imports from it (the framework's D189), and again by the next run if it did not come.
 */
export async function run(agda: Agda, text: string, make: Parameters<typeof runAgda>[3]) {
  if (agda.std.size === 0 && needsLibrary(text)) {
    agda.loading ??= fetch("stdlib.bin")
      .then((r) => r.arrayBuffer())
      .then((b) => {
        for (const [path, bytes] of unpackFiles(new Uint8Array(b))) agda.std.set(path, bytes);
      });
    const loading = agda.loading;
    loading.catch(() => {
      if (agda.loading === loading) agda.loading = undefined;
    });
    await loading;
  }
  return runAgda(agda.module, agda.std, text, make);
}
