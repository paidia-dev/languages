/**
 * Completion in a program that is being written, which GHC does not take as it stands. The names in
 * scope are the same with an expression in place of the word at the cursor, and without the
 * declarations that GHC refuses: so the worker asks GHC about the program as `atCursor` gives it,
 * then without what stands where the errors are (`without`), and last with nothing but its imports
 * (`header`). No line moves, so GHC's places stay those of the document.
 */

/** The word at the cursor. */
export interface Word {
  line: number;
  /** Where it starts, its qualifier included. */
  start: number;
  /** `Data.Map` of `Data.Map.ins`, "" for none; undefined right after a dot that qualifies nothing. */
  qualifier: string | undefined;
}

const WORD = /(?:[A-Z][\w']*\.)*[\w']*$/;

export function wordAt(text: string, line: number, character: number): Word {
  const before = (text.split("\n")[line] ?? "").slice(0, character);
  const word = WORD.exec(before)?.[0] ?? "";
  const start = before.length - word.length;
  const dot = word.lastIndexOf(".");
  if (dot >= 0) return { line, start, qualifier: word.slice(0, dot) };
  return { line, start, qualifier: word === "" && before.endsWith(".") ? undefined : "" };
}

/** The program with `()` in place of the word: an expression, a pattern or a type, as may be missing. */
export function atCursor(text: string, { line, start }: Word): string {
  const lines = text.split("\n");
  const written = lines[line] ?? "";
  const end = start + (/^[\w'.]*/.exec(written.slice(start))?.[0].length ?? 0);
  lines[line] = `${written.slice(0, start)}()${written.slice(end)}`;
  return lines.join("\n");
}

/** What stands at the margin from one line to the next that has something there. */
interface Chunk {
  from: number;
  to: number;
  /** The name it is about: the first of a declaration's, `<+>` of `(<+>)`, or a keyword; "" for none. */
  name: string;
}

/** The line starts a chunk: not one that only goes on (a closing bracket) or a comment. */
const MARGIN = /^(?!--)[^\s)\]}{]/;

function chunks(lines: string[]): Chunk[] {
  const found: Chunk[] = [];
  for (const [i, line] of lines.entries()) {
    if (!MARGIN.test(line)) continue;
    const last = found.at(-1);
    if (last) last.to = i;
    const [, name = "", operator = name] = /^(?:([\w']+)|\(([^\w\s()]+)\))/.exec(line) ?? [];
    found.push({ from: i, to: lines.length, name: operator });
  }
  return found;
}

const KEPT = /^(?:module|import)$/;
const KEYWORD =
  /^(?:module|import|data|newtype|type|class|instance|deriving|infix[lr]?|foreign|default)$/;

/**
 * The program without the declarations at `at` (lines), and without the other clauses and the
 * signature of what they define. An error at a declaration's first line may be about the one before,
 * which has not ended: that one goes first. Undefined if there is nothing to leave out.
 */
export function without(text: string, at: number[]): string | undefined {
  const lines = text.split("\n");
  const all = chunks(lines);
  const gone = new Set<Chunk>();
  for (const line of at) {
    const i = all.findLastIndex(({ from }) => from <= line);
    const [before, here] = [all[i - 1], all[i]];
    const wrong = here?.from === line && before && !KEPT.test(before.name) ? before : here;
    if (wrong) gone.add(wrong);
  }
  const names = new Set(
    [...gone].map(({ name }) => name).filter((name) => name !== "" && !KEYWORD.test(name)),
  );
  for (const chunk of all) if (names.has(chunk.name)) gone.add(chunk);
  if (gone.size === 0) return undefined;
  for (const { from, to } of gone) lines.fill("", from, to);
  return lines.join("\n");
}

/** The program's header and imports alone. */
export function header(text: string): string {
  const lines = text.split("\n");
  for (const { from, to, name } of chunks(lines)) if (!KEPT.test(name)) lines.fill("", from, to);
  return lines.join("\n");
}
