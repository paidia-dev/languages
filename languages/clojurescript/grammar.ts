/**
 * Writes the package's grammar: Shiki's Clojure grammar (MIT), which is the one of Visual Studio
 * Code and serves ClojureScript too, with a rule for characters (grammar-rules.ts). Run by
 * modules/languages/clojurescript.nix.
 *
 *   node languages/clojurescript/grammar.ts <out-dir>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withRules } from "../grammar-rules.ts";
import { CLOJURE } from "./grammar-rules.ts";

const out = process.argv[2];
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/clojure")) as { default: { scopeName: string }[] };
const [grammar] = module.default;
if (module.default.length !== 1 || !grammar) throw new Error("clojure: expected one grammar");
writeFileSync(
  join(out, "clojure.tmLanguage.json"),
  `${JSON.stringify(withRules(grammar, CLOJURE))}\n`,
);
console.log(`clojure: ${grammar.scopeName}`);
