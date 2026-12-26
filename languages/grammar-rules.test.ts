import { type Grammar, Highlighter } from "@paidia/core/highlight";
import clojure from "@shikijs/langs/clojure";
import javascript from "@shikijs/langs/javascript";
import prolog from "@shikijs/langs/prolog";
import python from "@shikijs/langs/python";
import typescript from "@shikijs/langs/typescript";
import { describe, expect, it } from "vitest";
import { CLOJURE } from "./clojurescript/grammar-rules.ts";
import { type Changes, withRules } from "./grammar-rules.ts";
import { JSDOC } from "./javascript/grammar-rules.ts";
import { PROLOG } from "./prolog/grammar-rules.ts";
import { PYTHON } from "./python/grammar-rules.ts";

/** What a page shows of `code`: each token's text and classes. */
function shown(grammar: Grammar, code: string) {
  const highlighter = new Highlighter([grammar]);
  return highlighter
    .tokenize(highlighter.language(grammar.scopeName) ?? "", code)
    .map(({ from, to, classes }) => [code.slice(from, to), classes]);
}

const GRAMMARS = { clojure, javascript, prolog, python, typescript } as unknown as Record<
  string,
  [Grammar]
>;
const grammarOf = (id: string) => (GRAMMARS[id] as [Grammar])[0];

describe("changed rules of a vendored grammar", () => {
  const texts: [string, Changes, string][] = [
    [
      "python",
      PYTHON,
      [
        '"""  >>> first(1)',
        "  ... second",
        '"""',
        "a = 1  # type:   int",
        "b = 1  # type:   # no",
        "c = r'''x",
        "''' + f\"{a!r}\" + 'open",
        "d = 2",
      ].join("\n"),
    ],
    ...["javascript", "typescript"].map((id): [string, Changes, string] => [
      id,
      JSDOC,
      `/**\n * @param {string} [name="a]b" [c] ]wrong text\n * @param {number} [a.b=${"x".repeat(60)}\n */\nlet a = 1;\n`,
    ]),
  ];
  it.each(texts)("%s's colour the same", (id, changes, code) => {
    const grammar = grammarOf(id);
    const changed = shown(withRules(grammar, changes), code);
    expect(changed).toEqual(shown(grammar, code));
    expect(new Set(changed.map(([, classes]) => classes)).size).toBeGreaterThan(3);
  });

  it("Python's strings after a \\ at the end of a line are strings, and no docstrings", () => {
    const code = "x = \\\n  'abc' \\\n  'def'\ny = 1\n";
    const tokens = shown(withRules(grammarOf("python"), PYTHON), code);
    const classes = (text: string) =>
      tokens.filter(([token]) => token?.includes(text)).map(([, of]) => of);
    expect(classes("'")).toEqual([
      expect.stringMatching(/string/),
      expect.stringMatching(/string/),
    ]);
    // After a docstring the statement would be over, and the second `\` plain text.
    expect(new Set(classes("\\")).size).toBe(1);
  });

  it("a rule that is not there is an error, so that a new release of the grammar is looked at", () => {
    expect(() => withRules({ patterns: [{ match: "a" }] }, { b: (rule) => rule })).toThrow(
      "no rule with b",
    );
  });

  // Where the editor counts no bracket: Enter behind `\(` does not indent.
  const characters: [string, Changes, string, string[]][] = [
    [
      "clojure",
      CLOJURE,
      String.raw`(def a [\( \" \; \newline {\) "("} (f \\)]) ; \(`,
      [
        String.raw`\(`,
        String.raw`\"`,
        String.raw`\;`,
        String.raw`\newline`,
        String.raw`\)`,
        "\\\\",
      ],
    ],
    [
      "prolog",
      PROLOG,
      String.raw`p(0'(, X) :- X = 0''', Y = 0'\n, ( X == 0'[ -> Y = 0'( ; a10'(' ), "0'(". % 0'(`,
      ["0'(", "0'''", String.raw`0'\n`, "0'[", "0'("],
    ],
    [
      "prolog",
      PROLOG,
      "?- L = [0'(, 0'\\x28\\, 0'\\u0028, 0'\\U00000028].",
      ["0'(", "0'\\x28\\", "0'\\u0028", "0'\\U00000028"],
    ],
  ];
  it.each(characters)("%s's characters hold no bracket of the code", (id, changes, line, found) => {
    const highlighter = new Highlighter([withRules(grammarOf(id), changes)]);
    const { literals } = highlighter.tokenizeLine(id, line, undefined);
    expect(literals.map(({ from, to }) => line.slice(from, to))).toEqual(found);
  });
});
