/**
 * Writes `libs.json`, the declaration files the language service reads: the
 * closure of TypeScript's `lib.esnext.d.ts` (no DOM), what the supported browsers run, and ./environment.ts.
 * Run by modules/languages/javascript.nix on TypeScript 6.0.3:
 *
 *   node languages/javascript/libs.ts <typescript-dir> <out.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ENVIRONMENT } from "./environment.ts";

const [dir, out] = process.argv.slice(2);
if (!dir || !out) throw new Error("usage: libs.ts <typescript-dir> <out.json>");

const files: Record<string, string> = {};
const visit = (name: string) => {
  if (name in files) return;
  const text = readFileSync(join(dir, "lib", name), "utf8");
  files[name] = text;
  for (const [, lib] of text.matchAll(/^\/\/\/\s*<reference\s+lib="([^"]+)"\s*\/>/gm))
    visit(`lib.${lib?.toLowerCase()}.d.ts`);
};
visit("lib.esnext.d.ts");
files["environment.d.ts"] = ENVIRONMENT;

writeFileSync(out, JSON.stringify({ files }));
console.log(`${Object.keys(files).length} files`);
