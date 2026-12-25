/**
 * Writes the package's grammar: Shiki's Dart grammar, which is the Dart team's own
 * (dart-lang/dart-syntax-highlight, BSD-3-Clause). Run by
 * modules/languages/dart.nix.
 *
 *   node languages/dart/grammar.ts <out-dir>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2];
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/dart")) as { default: { scopeName: string }[] };
const [grammar] = module.default;
if (module.default.length !== 1 || grammar?.scopeName !== "source.dart")
  throw new Error("dart: expected one grammar, source.dart");
writeFileSync(join(out, "dart.tmLanguage.json"), `${JSON.stringify(grammar)}\n`);
