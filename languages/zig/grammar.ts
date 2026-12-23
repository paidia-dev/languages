/**
 * Writes the TextMate grammar of Zig from Shiki's `@shikijs/langs` (MIT; the grammar is the Zig
 * extension's for VS Code, MIT), with Shiki's licence, run in the repository's node_modules by
 * modules/languages/zig.nix:
 *
 *   node languages/zig/grammar.ts <out-dir>
 *
 * Writes `zig.tmLanguage.json` and `LICENSE.grammar`.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [out] = process.argv.slice(2);
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/zig")) as { default: { scopeName: string }[] };
const [grammar] = module.default;
if (module.default.length !== 1 || grammar?.scopeName !== "source.zig")
  throw new Error("zig: expected one grammar, source.zig");
writeFileSync(join(out, "zig.tmLanguage.json"), `${JSON.stringify(grammar)}\n`);
copyFileSync(
  join(import.meta.dirname, "../../node_modules/@shikijs/langs/LICENSE"),
  join(out, "LICENSE.grammar"),
);
