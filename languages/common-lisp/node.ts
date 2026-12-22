/** Starts ECL under Node.js from the folder it was built in, for words-json.ts and the checks. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { type Ecl, type Files, type Host, startEcl } from "./ecl.ts";

const modules = new Map<string, Promise<WebAssembly.Module>>();

export async function startNode(
  dir: string,
  driver: string,
  host: Host,
  more?: Files["more"],
): Promise<Ecl> {
  const root = globalThis as { createEcl?: unknown };
  root.createEcl ??= createRequire(import.meta.url)(join(dir, "ecl.js"));
  const module = modules.get(dir) ?? WebAssembly.compile(readFileSync(join(dir, "ecl.wasm")));
  modules.set(dir, module);
  return startEcl(
    {
      module: await module,
      driver: readFileSync(driver),
      help: readFileSync(join(dir, "help.doc")),
      ...(more ? { more } : {}),
    },
    host,
  );
}
