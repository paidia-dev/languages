/**
 * Writes `reference.json`, what hover and completion say of jslogo's procedures: the forms and
 * descriptions of its own language guide (`language.html`). Run by modules/languages/logo.nix.
 *
 *   node languages/logo/reference.ts <jslogo's source> <out.json>
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { read } from "./guide.ts";

const [source, out] = process.argv.slice(2);
if (!source || !out) throw new Error("usage: reference.ts <source> <out.json>");
const reference = read(await readFile(join(source, "language.html"), "utf8"));
const count = Object.keys(reference).length;
if (count < 200) throw new Error(`only ${count} procedures: has the guide's markup changed?`);
await writeFile(out, `${JSON.stringify(reference)}\n`);
console.log(`${count} procedures`);
