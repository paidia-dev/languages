/**
 * Packs Nix libraries into `library.json`, which the run worker gives each evaluation (evaluate.ts):
 * the files by path, and the search path that finds them, so that `mine=<dir>` is `<mine>`. Run by
 * modules/languages/nix.nix, which checks the libraries with Nix first:
 *
 *   node languages/nix/pack.ts <library.json> <name>=<file or directory> …
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import type { Library } from "./evaluate.ts";

const [out, ...given] = process.argv.slice(2);
if (!out) throw new Error("usage: pack.ts <library.json> <name>=<path> …");

const utf8 = new TextDecoder("utf-8", { fatal: true });
const files: Record<string, string> = {};
const path: string[] = [];

for (const one of given) {
  const [, name = "", root = ""] = /^([^=]+)=(.+)$/.exec(one) ?? [];
  const to = `/libraries/${name}`;
  path.push(`${name}=${to}`);
  const add = (below: string) => {
    const file = root + below;
    if (statSync(file).isDirectory()) {
      for (const entry of readdirSync(file).sort()) add(`${below}/${entry}`);
      return;
    }
    try {
      files[to + below] = utf8.decode(readFileSync(file));
    } catch {
      console.error(
        `The Nix library ${name} cannot be used in a playground: ${below.slice(1)} is not a text`,
      );
      process.exit(1);
    }
  };
  add("");
}

const library: Library = { path: path.join(":"), files };
writeFileSync(out, JSON.stringify(library));
