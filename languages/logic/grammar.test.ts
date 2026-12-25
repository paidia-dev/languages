import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type Grammar, Highlighter } from "@paidia/core/highlight";
import { expect, it } from "vitest";

it.each(["logic", "linear-logic", "modal-logic", "lambda", "calculus"])(
  "%s: a comment may follow code, and a pragma has a line of its own",
  async (id) => {
    const grammar = JSON.parse(
      await readFile(join(import.meta.dirname, `${id}.tmLanguage.json`), "utf8"),
    ) as Grammar;
    const highlighter = new Highlighter([grammar], { tokenizeTimeLimit: 0 });
    /** The classes of what stands in the line from a word on. */
    const classes = (line: string, from: string) =>
      highlighter
        .tokenize(highlighter.language(grammar.scopeName) ?? "", line)
        .filter((token) => token.to > line.indexOf(from))
        .map((token) => token.classes);
    const comment = classes("% the axiom", "%");
    expect(comment).toHaveLength(1);
    expect(classes("a % the axiom", "%")).toEqual(comment);
    expect(classes("a % fragment: K", "%")).toEqual(comment);
    expect(classes("  % fragment: K", "fragment")).not.toEqual(comment);
  },
);
