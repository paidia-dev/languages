/**
 * Writes the PHP TextMate grammar from Shiki's `@shikijs/langs` (MIT; the
 * grammar is VS Code's, MIT, from the Atom package language-php), with Shiki's
 * licence, run in the repository's node_modules by modules/languages/php.nix:
 *
 *   node languages/php/grammar.ts <out-dir>
 *
 * Writes `php.tmLanguage.json` and `LICENSE.grammar`.
 *
 * Shiki's grammar reads a text as PHP from its first character, and leaves HTML,
 * SQL, JavaScript, CSS, JSON and XML to six other grammars. A PHP file is HTML
 * until `<?php`, and a package holds one grammar. So the rules are kept for the
 * code between the tags, a few rules here colour the HTML around it, and the
 * references to other grammars go (a query in a text is coloured as a text).
 * A call's own scope goes too: the highlighter's theme has it from PHP's grammar as
 * the colour of a function, and it would reach every argument. So does the scope of a link
 * in a comment, which is one for prose.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [out] = process.argv.slice(2);
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

interface Rule {
  include?: string;
  patterns?: Rule[];
  [key: string]: unknown;
}
interface Grammar extends Rule {
  scopeName: string;
  patterns: Rule[];
  repository: Record<string, Rule>;
}

const module = (await import("@shikijs/langs/php")) as unknown as { default: Grammar[] };
const php = module.default.find((g) => g.scopeName === "source.php");
if (!php) throw new Error("php: no grammar source.php");

const DROPPED = /^(?:meta\.(?:function|method)-call|markup)\b/;

/** The rule with the code's root renamed, without the other grammars and the dropped scopes. */
function own<T>(value: T): T {
  if (Array.isArray(value))
    return value
      .filter((v: Rule) => v?.include === undefined || /^[#$]/.test(v.include))
      .map(own) as T;
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, v]) => !(key === "name" && typeof v === "string" && DROPPED.test(v)))
      .map(([key, v]) => [key, key === "include" && v === "$self" ? "#php-code" : own(v)]),
  ) as T;
}

const quoted = (quote: string, name: string): Rule => ({
  begin: quote,
  end: quote,
  name: `string.quoted.${name}.html`,
  patterns: [{ include: "#php-tag" }],
});

const grammar = {
  name: "php",
  displayName: "PHP",
  scopeName: "source.php",
  patterns: [{ include: "#php-tag" }, { include: "#html" }],
  repository: {
    ...own(php.repository),
    "php-code": { patterns: own(php.patterns) },
    "php-tag": {
      begin: "<\\?(?i:php(?=\\s|$)|=)",
      beginCaptures: { 0: { name: "punctuation.section.embedded.begin.php" } },
      end: "\\?>",
      endCaptures: { 0: { name: "punctuation.section.embedded.end.php" } },
      patterns: [{ include: "#php-code" }],
    },
    html: {
      patterns: [
        { begin: "<!--", end: "-->", name: "comment.block.html" },
        {
          begin: "(</?)([A-Za-z][A-Za-z0-9-]*)",
          beginCaptures: {
            1: { name: "punctuation.definition.tag.begin.html" },
            2: { name: "entity.name.tag.html" },
          },
          end: "/?>",
          endCaptures: { 0: { name: "punctuation.definition.tag.end.html" } },
          patterns: [
            { include: "#php-tag" },
            { match: "[A-Za-z:@][A-Za-z0-9:_.-]*", name: "entity.other.attribute-name.html" },
            quoted('"', "double"),
            quoted("'", "single"),
          ],
        },
        {
          match: "&(?:[A-Za-z][A-Za-z0-9]*|#[0-9]+|#x[0-9A-Fa-f]+);",
          name: "constant.character.entity.html",
        },
      ],
    },
  },
};
writeFileSync(join(out, "php.tmLanguage.json"), `${JSON.stringify(grammar)}\n`);
copyFileSync(
  join(import.meta.dirname, "../../node_modules/@shikijs/langs/LICENSE"),
  join(out, "LICENSE.grammar"),
);
