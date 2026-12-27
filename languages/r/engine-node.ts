/** R under Node, from the package's directory: for the checks. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { runInThisContext } from "node:vm";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import type { Manifest } from "@paidia/protocol";
import { type CreateR, instances } from "./engine.ts";
import { Bundles, type Listing } from "./files.ts";

export async function loadRFrom(dir: string) {
  // The loader is built for a worker: give it the names it looks for.
  Object.assign(globalThis, {
    self: globalThis,
    importScripts() {},
    location: { href: "blob:null/r" },
    WorkerGlobalScope: class {},
    require: createRequire(import.meta.url),
  });
  runInThisContext(`${readFileSync(join(dir, "r.js"), "utf8")}\nglobalThis.createR = createR;`);
  const { createR } = globalThis as unknown as { createR: CreateR };
  const listing: Listing = JSON.parse(readFileSync(join(dir, "files.json"), "utf8"));
  // How the framework stored each file: its manifest says so, and brotli has no mark of its own.
  const manifest: Manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  const variants = manifest.workers.flatMap((worker) => worker.variants);
  const encodings = new Map(
    variants.flatMap(({ files }) => files).map(({ path, encoding }) => [path, encoding]),
  );
  const unpacked = { gzip: gunzipSync, brotli: brotliDecompressSync };
  const bundles = new Bundles(listing);
  const need = async (name: string) => {
    if (bundles.has(name)) return;
    const file = listing.bundles[name];
    if (file === undefined) throw new Error(`no bundle ${name}`);
    const stored = readFileSync(join(dir, file));
    const encoding = encodings.get(file);
    await bundles.add(name, new Uint8Array(encoding ? unpacked[encoding](stored) : stored));
  };
  await need("base");
  const module = await WebAssembly.compile(readFileSync(join(dir, "r.wasm")));
  return { make: instances(createR, module, bundles), bundles, need };
}
