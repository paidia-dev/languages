/**
 * Writes the Nix TextMate grammar from Shiki's `@shikijs/langs` (MIT), with Shiki's licence, run by
 * modules/languages/nix.nix in the repository's node_modules:
 *
 *   node languages/nix/grammar.ts <out-dir>
 *
 * Writes `nix.tmLanguage.json` and `nix.tmLanguage.LICENSE`.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2];
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

// Beside it Shiki has a grammar for Nix in Markdown.
const module = (await import("@shikijs/langs/nix")) as { default: { scopeName: string }[] };
const grammar = module.default.find(({ scopeName }) => scopeName === "source.nix");
if (!grammar) throw new Error("nix: no grammar source.nix");
writeFileSync(
  join(out, "nix.tmLanguage.json"),
  `${JSON.stringify({ ...grammar, embeddedLangs: undefined })}\n`,
);
copyFileSync(
  join(import.meta.dirname, "../../node_modules/@shikijs/langs/LICENSE"),
  join(out, "nix.tmLanguage.LICENSE"),
);
