/**
 * Packs files (./pack.ts), each by its name:
 *
 *   node languages/_dotnet/pack-files.ts <out.wasm> [<file>...]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { pack } from "./pack.ts";

const [out, ...files] = process.argv.slice(2);
if (!out) throw new Error("usage: pack-files.ts <out.wasm> [<file>...]");
const named = files.map((file): [string, Uint8Array] => [basename(file), readFileSync(file)]);
writeFileSync(out, pack(named.sort(([a], [b]) => (a < b ? -1 : 1))));
