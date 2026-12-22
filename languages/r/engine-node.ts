/** R under Node, from the package's directory: for the checks. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { runInThisContext } from "node:vm";
import { gunzipSync } from "node:zlib";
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
  const bundles = new Bundles(listing);
  const need = async (name: string) => {
    if (bundles.has(name)) return;
    const file = listing.bundles[name];
    if (file === undefined) throw new Error(`no bundle ${name}`);
    // The framework stores a package's data as gzip, and unpacks it in the page.
    const stored = readFileSync(join(dir, file));
    const isPacked = stored[0] === 0x1f && stored[1] === 0x8b;
    await bundles.add(name, new Uint8Array(isPacked ? gunzipSync(stored) : stored));
  };
  await need("base");
  const module = await WebAssembly.compile(readFileSync(join(dir, "r.wasm")));
  return { make: instances(createR, module, bundles), bundles, need };
}
