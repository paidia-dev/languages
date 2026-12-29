/**
 * Writes the TextMate grammar of SPARQL from Shiki's `@shikijs/langs`. It includes that of Turtle, whose
 * rules become a part of this one, so that the package has one file. Run by modules/languages/sparql.nix:
 *
 *   node languages/sparql/grammar.ts <out-dir>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2];
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

interface Grammar {
  scopeName: string;
  patterns: { include?: string }[];
  repository: Record<string, unknown>;
  embeddedLangs?: string[];
}
const { default: grammars } = (await import("@shikijs/langs/sparql")) as { default: Grammar[] };
const find = (scope: string): Grammar => {
  const found = grammars.find(({ scopeName }) => scopeName === scope);
  if (!found) throw new Error(`Shiki's grammar of SPARQL has no ${scope}`);
  return found;
};
const turtle = find("source.turtle");
const { embeddedLangs: _, ...sparql } = find("source.sparql");
// A rule for constraints in another language, in texts that no query has.
const rules = turtle.patterns.filter(({ include }) => include !== "#rule-constraint");
const { "rule-constraint": __, ...repository } = turtle.repository;
const grammar = {
  ...sparql,
  patterns: sparql.patterns.flatMap((rule) => (rule.include === "source.turtle" ? rules : [rule])),
  repository: { ...repository, ...sparql.repository },
};
writeFileSync(join(out, "sparql.tmLanguage.json"), `${JSON.stringify(grammar)}\n`);
