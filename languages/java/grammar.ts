/**
 * Writes the Java TextMate grammar from Shiki's `@shikijs/langs` (MIT), with Shiki's licence,
 * run in the repository's node_modules by modules/languages/java.nix:
 *
 *   node languages/java/grammar.ts <out-dir>
 *
 * Writes `java.tmLanguage.json` and `LICENSE.grammar`.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [out] = process.argv.slice(2);
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/java")) as { default: { scopeName: string }[] };
const [grammar] = module.default;
if (module.default.length !== 1 || grammar?.scopeName !== "source.java")
  throw new Error("java: expected one grammar, source.java");
writeFileSync(join(out, "java.tmLanguage.json"), `${JSON.stringify(grammar)}\n`);
copyFileSync(
  join(import.meta.dirname, "../../node_modules/@shikijs/langs/LICENSE"),
  join(out, "LICENSE.grammar"),
);
