/** The interpreter under Node, from a directory: for the build's scripts and the checks. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { runInThisContext } from "node:vm";
import { instances } from "./engine.ts";

export async function loadPhpFrom(dir: string): Promise<ReturnType<typeof instances>> {
  // The loader is built for a worker: give it the names it looks for.
  Object.assign(globalThis, {
    self: globalThis,
    importScripts() {},
    location: { href: "blob:null/php" },
    WorkerGlobalScope: class {},
    require: createRequire(import.meta.url),
  });
  const loader = readFileSync(join(dir, "php.js"), "utf8");
  runInThisContext(`${loader}\nglobalThis.createPhp = createPhp;`);
  const { createPhp } = globalThis as unknown as { createPhp: Parameters<typeof instances>[0] };
  return instances(createPhp, await WebAssembly.compile(readFileSync(join(dir, "php.wasm"))));
}
