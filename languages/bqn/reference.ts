/**
 * Writes the package's `reference.json` (help.ts) and `symbols.json`, the glyphs that the editor puts in place
 * of `\` and a key (the framework's D260), from the sources of BQN and of CBQN. Run by
 * modules/languages/bqn.nix.
 *
 *   node languages/bqn/reference.ts <mlochbaum/BQN> <dzaima/CBQN> <out directory>
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Glyph, helpPage, keyMap, type Reference, systemValues, withCases } from "./help.ts";

const [bqn, cbqn, out] = process.argv.slice(2);
if (!bqn || !cbqn || !out) throw new Error("usage: reference.ts <BQN> <CBQN> <out directory>");
const read = (...path: string[]) => readFile(join(...path), "utf8");

const pages: Record<string, Glyph> = {};
for (const file of (await readdir(join(bqn, "help"))).sort()) {
  if (!file.endsWith(".md") || file === "README.md") continue;
  const page = helpPage(await read(bqn, "help", file));
  if (page.glyphs.length === 0) throw new Error(`help/${file} names no glyph`);
  for (const glyph of page.glyphs) pages[glyph] = page.glyph;
}
const glyphs = withCases(pages);
const reference: Reference = {
  keys: keyMap(await read(bqn, "editors", "inputrc"), glyphs),
  glyphs,
  // The WebAssembly build has neither processes nor native libraries.
  system: systemValues(
    await read(cbqn, "docs", "system.md"),
    await read(bqn, "spec", "system.md"),
    ["•SH", "•FFI"],
  ),
};
await writeFile(join(out, "reference.json"), JSON.stringify(reference));
const symbols = Object.entries(reference.keys).map(([key, symbol]) => {
  const title = glyphs[symbol]?.names.join(", ");
  return [key, title ? { symbol, title } : symbol];
});
await writeFile(join(out, "symbols.json"), JSON.stringify(Object.fromEntries(symbols)));
