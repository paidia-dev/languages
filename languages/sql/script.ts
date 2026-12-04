/**
 * A script as SQLite sees it: its statements, each prepared by SQLite itself,
 * so that its own rules decide where one ends (a trigger's body has
 * semicolons) and what is an error.
 */
import type { Database, Statement as Prepared } from "sql.js";
import { nameOf, skipTrivia, type Token, tokenize } from "./text.ts";

export interface Step {
  /** Where the statement starts (its first token) and ends (after its `;`, if it has one). */
  start: number;
  end: number;
  /** The statement prepared, if SQLite accepted it. */
  prepared?: Prepared;
  /** SQLite's message, if it did not. */
  error?: string;
}

export const messageOf = (thrown: unknown): string =>
  thrown instanceof Error ? thrown.message : String(thrown);

/** The offset after the next top-level `;` from `from`, or the text's end. */
function statementEnd(text: string, from: number): number {
  const semicolon = tokenize(text, from).find((t) => t.kind === "punct" && t.text === ";");
  return semicolon ? semicolon.end : text.length;
}

const trimEnd = (text: string, start: number, end: number): number => {
  let e = end;
  while (e > start && /\s/.test(text[e - 1] ?? "")) e--;
  return e;
};

/**
 * Calls `visit` for each statement of `text`, in order, with the statement
 * prepared (not run) or SQLite's error. The statement is freed when `visit`
 * returns. A statement that does not prepare ends at its next `;`, and the
 * script goes on from there. `visit` may return `false` to stop.
 *
 * One iterator per statement: SQLite's tail pointer says where the next one
 * starts, and an empty statement (`;;`) would otherwise end the iteration.
 */
export function eachStatement(
  db: Database,
  text: string,
  visit: (step: Step) => undefined | false,
): void {
  let pos = 0;
  for (;;) {
    pos = skipTrivia(text, pos, true);
    if (pos >= text.length) return;
    const rest = text.slice(pos);
    let iterator: ReturnType<Database["iterateStatements"]> | undefined;
    let step: Step;
    let next: number;
    try {
      iterator = db.iterateStatements(rest);
      const result = iterator.next();
      if (result.done) {
        iterator.return();
        return;
      }
      next = pos + rest.length - iterator.getRemainingSQL().length;
      step = { start: pos, end: trimEnd(text, pos, next), prepared: result.value };
    } catch (thrown) {
      next = statementEnd(text, pos);
      step = { start: pos, end: trimEnd(text, pos, next), error: messageOf(thrown) };
    }
    const stop = visit(step) === false;
    try {
      iterator?.return();
    } catch {
      // The iterator had already finalised itself on an error.
    }
    if (stop) return;
    pos = Math.max(next, pos + 1);
  }
}

/** SQLite's error for `text` as one statement, if it has one. */
export function probe(db: Database, text: string): string | undefined {
  let iterator: ReturnType<Database["iterateStatements"]> | undefined;
  try {
    iterator = db.iterateStatements(text);
    iterator.next();
    return undefined;
  } catch (thrown) {
    return messageOf(thrown);
  } finally {
    try {
      iterator?.return();
    } catch {
      // Already finalised.
    }
  }
}

/** The tokens of a statement without its comments. */
export const significant = (text: string, start: number, end: number): Token[] =>
  tokenize(text, start, end).filter((t) => t.kind !== "comment");

const lower = (t: Token | undefined): string => (t?.kind === "word" ? t.text.toLowerCase() : "");

/**
 * Why a statement may not run, or undefined. The database is in memory and
 * ends with the run, but a file ATTACHed or written by VACUUM INTO lives in
 * the worker's memory file system, and the next run would find it.
 */
export function refusal(tokens: Token[]): string | undefined {
  const first = lower(tokens[0]);
  if (first === "vacuum" && tokens.some((t) => lower(t) === "into"))
    return "VACUUM INTO is not available: the database is in memory";
  if (first !== "attach") return undefined;
  const file = tokens[lower(tokens[1]) === "database" ? 2 : 1];
  const memory = file?.kind === "string" && ["':memory:'", "''"].includes(file.text);
  return memory && lower(tokens[tokens.indexOf(file) + 1]) === "as"
    ? undefined
    : "ATTACH is available only for ':memory:': the database is in memory";
}

/** CREATE, ALTER and DROP change the schema. */
export function changesSchema(tokens: Token[]): boolean {
  return ["create", "alter", "drop"].includes(lower(tokens[0]));
}

const DML = ["insert", "replace", "update", "delete"];

/** Whether the statement is an INSERT, REPLACE, UPDATE or DELETE, perhaps after WITH. */
export function isDml(tokens: Token[]): boolean {
  const first = lower(tokens[0]);
  if (DML.includes(first)) return true;
  if (first !== "with") return false;
  let depth = 0;
  for (const t of tokens.slice(1)) {
    if (t.text === "(") depth++;
    else if (t.text === ")") depth--;
    else if (depth === 0 && [...DML, "select", "values"].includes(lower(t)))
      return DML.includes(lower(t));
  }
  return false;
}

/**
 * What to run to learn the schema a statement makes, without its cost:
 * `CREATE TABLE t AS SELECT …` would run the query (a runaway one would hang
 * the language server), so it creates the same table from the same query
 * with `LIMIT 0`. Any other statement is itself.
 */
export function schemaOnly(text: string, tokens: Token[]): string {
  const first = tokens[0]?.start ?? 0;
  const last = tokens.at(-1);
  const whole = text.slice(first, last?.end ?? first);
  if (lower(tokens[0]) !== "create") return whole;
  let i = 1;
  if (["temp", "temporary"].includes(lower(tokens[i]))) i++;
  if (lower(tokens[i]) !== "table") return whole;
  i++;
  if (lower(tokens[i]) === "if") i += 3;
  // [schema.]name
  i++;
  if (tokens[i]?.text === ".") i += 2;
  const as = tokens[i];
  if (!as || lower(as) !== "as") return whole;
  const end = last?.text === ";" ? last.start : (last?.end ?? as.end);
  return `${text.slice(first, as.start)}AS SELECT * FROM (${text.slice(as.end, end)}) LIMIT 0`;
}

/** The first token of `tokens` named `name` (lower-case, unquoted), or undefined. */
export function findName(tokens: Token[], name: string): Token | undefined {
  return tokens.find((t) => nameOf(t) === name);
}
