/**
 * Loads what both workers run on: Agda's WebAssembly module and the bundled
 * part of the standard library (stdlib.bin, ./stdlib.ts). The workers are
 * classic scripts that read these from the package through the world's
 * `fetch` (the framework's docs/protocol.md §3.1).
 */
import { unpack } from "../pack.ts";
import { type Commands, type Files, type Run, runAgda } from "./engine.ts";
import { canStay, StayingAgda } from "./staying.ts";
import { imports, isBuiltIn, withoutComments } from "./names.ts";

export interface Agda {
  module: WebAssembly.Module;
  /** The standard library: empty until a text imports from it (`run`). */
  std: Files;
  loading?: Promise<void> | undefined;
  /** The Agda that stays, where the browser can suspend one; else each text gets its own. */
  staying?: StayingAgda | undefined;
}

/** `patience` and `readsFirst` are for an Agda that stays (`StayingAgda`, ./staying.ts). */
export async function loadAgda(patience: number, readsFirst: boolean): Promise<Agda> {
  const module = await WebAssembly.compileStreaming(fetch("agda.wasm"));
  const std: Files = new Map();
  const staying = canStay() ? new StayingAgda(module, std, patience, readsFirst) : undefined;
  return { module, std, staying };
}

/** Whether the text imports a module that Agda does not have built in. */
const needsLibrary = (text: string) =>
  imports(withoutComments(text)).some((name) => !isBuiltIn(name));

/**
 * Asks Agda about a text. The standard library (stdlib.bin, 16.6 MB by default) is fetched when the text
 * first imports from it (the framework's D189), and again for the next one if it did not come.
 *
 * Once `signal` is aborted nobody waits for the answer, and the promise rejects with its reason; an Agda
 * that cannot be suspended does not hear of it while it computes. `limit` is for that one (`runAgda`).
 */
export async function run(
  agda: Agda,
  text: string,
  commands: Commands,
  signal?: AbortSignal,
  limit?: (load: number) => number,
): Promise<Run> {
  if (agda.std.size === 0 && needsLibrary(text)) {
    agda.loading ??= fetch("stdlib.bin")
      .then((r) => r.arrayBuffer())
      .then((b) => {
        for (const [path, bytes] of unpack(new Uint8Array(b))) agda.std.set(path, bytes);
      });
    const loading = agda.loading;
    loading.catch(() => {
      if (agda.loading === loading) agda.loading = undefined;
    });
    await loading;
  }
  signal?.throwIfAborted();
  return agda.staying
    ? agda.staying.check(text, commands, signal)
    : runAgda(agda.module, agda.std, text, commands, limit);
}
