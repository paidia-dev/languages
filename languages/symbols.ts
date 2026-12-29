/**
 * Writes the `symbols.json` of a language that is written with symbols no keyboard has: what a reader types them by
 * (`\to` for `→`; docs/plan.md L116). It is made from the table of the language's own editor, so that the names
 * are those that its readers know. Run by modules/languages/_symbols.nix:
 *
 *   node languages/symbols.ts <agda|lean|rzk> <the editor's table> <first-symbols.json> <symbols.json>
 *
 * `first-symbols.json` is written by hand: the symbols that a newcomer needs most, since the reader sees the
 * list in the table's order, and those that the editor's table would give otherwise than expected.
 */
import { readFileSync, writeFileSync } from "node:fs";

type Table = Record<string, string>;
interface Trie {
  /** The symbols of the name that ends here. */
  ">>"?: string[];
  [character: string]: Trie | string[] | undefined;
}

/** What a reader can see: no control character, white space, or character that only changes others. */
const SEEN = /^[^\p{Cc}\p{Cf}\p{Z}\p{M}]/u;

/**
 * The table of Agda's extension for VS Code, a tree of characters. A name may have several symbols, and there the
 * reader goes on through them; here the first counts. Names whose first is on every keyboard are left out:
 * `\(` would take the `\` from `\(x : A) → …`, which is a function.
 */
function agda(text: string): Table {
  const table: Table = {};
  const walk = (tree: Trie, name: string) => {
    for (const [key, value] of Object.entries(tree)) {
      if (!Array.isArray(value)) walk(value ?? {}, name + key);
      else if (value[0] && !/^[ -~]*$/.test(value[0])) table[name] = value[0];
    }
  };
  walk(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)), "");
  return table;
}

/** The table of Lean's extension for VS Code; `$CURSOR` is where the reader types on. */
const lean = (text: string): Table =>
  Object.fromEntries(
    Object.entries(JSON.parse(text) as Table).map(([name, symbol]) => [
      name,
      symbol.replace("$CURSOR", "$0"),
    ]),
  );

/** The table in the source of Rzk's own playground, a name and its symbol on each line. */
const rzk = (text: string): Table =>
  Object.fromEntries(
    [...text.matchAll(/^\s+'([^']+)': '([^']+)',$/gm)].map(([, name = "", symbol = ""]) => [
      name,
      symbol,
    ]),
  );

const FORMS: Record<string, (text: string) => Table> = { agda, lean, rzk };

/** The table for the page: `first` in front, then the editor's. A name ends at white space, so it has none. */
export function symbols(form: string, text: string, first: Table): Table {
  const table = FORMS[form]?.(text) ?? {};
  if (Object.keys(table).length === 0) throw new Error(`no table of ${form}'s in its form`);
  const usable = Object.entries(table).filter(
    ([name, symbol]) => !/\s/.test(name) && SEEN.test(symbol),
  );
  return { ...first, ...Object.fromEntries(usable), ...first };
}

if (import.meta.main) {
  const [form, table, first, out] = process.argv.slice(2);
  if (!form || !table || !first || !out)
    throw new Error(
      "usage: symbols.ts <agda|lean|rzk> <table> <first-symbols.json> <symbols.json>",
    );
  const [text, front] = [table, first].map((path) => readFileSync(path, "utf8"));
  const made = symbols(form, text ?? "", JSON.parse(front ?? ""));
  writeFileSync(out, `${JSON.stringify(made)}\n`);
  console.log(`${Object.keys(made).length} names`);
}
