/**
 * The errors of a Logo text without running it. A Logo command's inputs are read before it runs,
 * so jslogo's own reading of each finds a name that nothing defines, a missing input or a
 * parenthesis left open: at the top level, in each procedure, and in the lists that REPEAT, IF
 * and the like run.
 */
import {
  type Failure,
  failure,
  follow,
  type Logo,
  type Statements,
  sameWords,
} from "./interpreter.ts";
import { inside, type Token, tokenize } from "./tokens.ts";

/** How many lists at the end of a command's inputs hold instructions. */
const RUNS: Record<string, number> = {
  repeat: 1,
  forever: 1,
  if: 1,
  ifelse: 2,
  iftrue: 1,
  ift: 1,
  iffalse: 1,
  iff: 1,
  for: 1,
  dotimes: 1,
  while: 1,
  until: 1,
  catch: 1,
  filled: 1,
};
/** What can define a procedure that the text does not show. */
const DEFINES = ["define", "copydef"];

const is = (token: Token | undefined, word: string) =>
  token?.kind === "word" && token.text.toLowerCase() === word;

export async function check(logo: Logo, text: string): Promise<Failure[]> {
  const found: Failure[] = [];
  const { tokens, unmatched } = tokenize(text);

  // The interpreter reads the whole text first: its words, or a bracket without its other half.
  let words: Statements = [];
  const execute = logo.execute;
  logo.execute = async (statements) => {
    words = statements;
  };
  try {
    await logo.run(text);
  } catch (error) {
    const at = unmatched && { ...unmatched, kind: "word" as const, text: "" };
    return [{ ...failure(error), ...(at ? { at } : {}) }];
  }
  logo.execute = execute;
  if (!sameWords(words, tokens)) return [];

  const lists: Token[] = [];
  const places = follow(logo, text, (command, inputs) => {
    const count = RUNS[command.text.toLowerCase()] ?? 0;
    if (count > 0) lists.push(...inputs.filter((i) => i.kind === "list").slice(-count));
  });

  /**
   * Reads statements; those of a list may end in a value, which IFELSE gives on. After an error it
   * goes on at the next line, for more unknown names only.
   */
  const read = async (statements: Statements, own: Token[], options = {}) => {
    for (let from = 0, first = true; from < own.length; first = false) {
      const rest = statements.slice(from);
      places.set(rest, own.slice(from));
      try {
        await logo.execute(rest, options);
        return;
      } catch (error) {
        const { at = own[from], ...failed } = failure(error);
        if (first || failed.message.startsWith("Don't know how to"))
          found.push({ ...failed, ...(at ? { at } : {}) });
        const line = text.indexOf("\n", at?.start);
        const next = own.findIndex((t) => t.start > line);
        if (line < 0 || next < 0) return;
        from = next;
      }
    }
  };

  // In the text's order, since a procedure is unknown until its TO has run.
  const blocks: { block: Statements; own: Token[] }[] = [];
  for (let from = 0; from < tokens.length; ) {
    const defines = is(tokens[from], "to");
    let to = from + 1;
    while (to < tokens.length && !is(tokens[to - (defines ? 1 : 0)], defines ? "end" : "to")) to++;
    await read(words.slice(from, to), tokens.slice(from, to));
    const block = defines ? logo.routines.get(tokens[from + 1]?.text ?? "")?.block : undefined;
    const own = block && places.get(block);
    if (block && own) blocks.push({ block, own });
    from = to;
  }
  for (const { block, own } of blocks) await read(block, own);
  for (let list = lists.pop(); list; list = lists.pop()) {
    const own = inside(text, list);
    await read(
      own.map((t) => (t.kind === "word" ? t.text : [])),
      own,
      { returnResult: true },
    );
  }

  const hidden = tokens.some((t) => DEFINES.some((name) => is(t, name)));
  const seen = new Set<number | undefined>();
  return found
    .filter((f) => !(hidden && f.message.startsWith("Don't know how to")))
    .sort((a, b) => (a.at?.start ?? 0) - (b.at?.start ?? 0))
    .filter((f) => !seen.has(f.at?.start) && seen.add(f.at?.start));
}
