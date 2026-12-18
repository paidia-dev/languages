/**
 * Writes the Scala TextMate grammar from Shiki's `@shikijs/langs` (MIT; the grammar is
 * scala/vscode-scala-syntax's, MIT, which knows Scala 3's syntax), with Shiki's licence, run in
 * the repository's node_modules by modules/languages/scala.nix:
 *
 *   node languages/scala/grammar.ts <out-dir>
 *
 * Writes `scala.tmLanguage.json` and `LICENSE.grammar`.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [out] = process.argv.slice(2);
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/scala")) as { default: { scopeName: string }[] };
const [grammar] = module.default;
if (module.default.length !== 1 || grammar?.scopeName !== "source.scala")
  throw new Error("scala: expected one grammar, source.scala");
writeFileSync(join(out, "scala.tmLanguage.json"), `${JSON.stringify(grammar)}\n`);
copyFileSync(
  join(import.meta.dirname, "../../node_modules/@shikijs/langs/LICENSE"),
  join(out, "LICENSE.grammar"),
);
