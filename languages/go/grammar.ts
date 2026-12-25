/**
 * Writes the Go TextMate grammar from Shiki's `@shikijs/langs` (MIT; the grammar is
 * worlpaker/go-syntax's, MIT, which Visual Studio Code ships), run in the
 * repository's node_modules by modules/languages/go.nix:
 *
 *   node languages/go/grammar.ts <out-dir>
 *
 * Writes `go.tmLanguage.json`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [out] = process.argv.slice(2);
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/go")) as { default: { scopeName: string }[] };
const [grammar] = module.default;
if (module.default.length !== 1 || grammar?.scopeName !== "source.go")
  throw new Error("go: expected one grammar, source.go");
writeFileSync(join(out, "go.tmLanguage.json"), `${JSON.stringify(grammar)}\n`);
