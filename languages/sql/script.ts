/**
 * A script as SQLite sees it: its statements, each prepared by SQLite itself,
 * so that its own rules decide where one ends (a trigger's body has
 * semicolons) and what is an error.
 */
import { type Connection, SqliteError, type Statement } from "./engine.ts";
import { nameOf, skipTrivia, textOf, type Token, tokenize } from "./text.ts";

export interface Step {
  /** Where the statement starts (its first token) and ends (after its `;`, if it has one). */
  start: number;
  end: number;
  /** The statement prepared, if SQLite accepted it. */
  prepared?: Statement;
  /** SQLite's error, if it did not: its message, and the index it points at if it says. */
  error?: SqliteError;
}

export const messageOf = (thrown: unknown): string =>
  thrown instanceof Error ? thrown.message : String(thrown);

const VISIBLE = "type IN ('table', 'view') AND name NOT LIKE 'sqlite_%'";

/** Commands of the sqlite3 program that a query answers too. */
const COMMANDS: Record<string, string> = {
  databases: "PRAGMA database_list",
  indexes: "SELECT name FROM sqlite_schema WHERE type = 'index'",
  schema: "SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL",
  tables: `SELECT name FROM sqlite_schema WHERE ${VISIBLE}`,
};

/**
 * What to say of a line that begins with a dot, such as `.tables`: a command of the sqlite3 program,
 * which SQLite itself does not know and most courses show. The program takes a name's beginning too.
 */
function dotCommand(line: string): string | undefined {
  const typed = /^\.([a-z]+)\b/i.exec(line)?.[1];
  if (!typed) return undefined;
  const known = Object.keys(COMMANDS).find(
    (name) => typed.length > 2 && name.startsWith(typed.toLowerCase()),
  );
  const instead = known ? `; here: ${COMMANDS[known]};` : "";
  return `.${typed} is a command of the sqlite3 program, not SQL${instead}`;
}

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
 * prepared (not run) or SQLite's error. The statement is finalised when
 * `visit` returns. SQLite's tail says where the next statement starts; one
 * that does not prepare ends at its next `;`, and the script goes on from
 * there. Comments and empty statements (`;;`) between them are skipped.
 * `visit` may return `false` to stop.
 */
export function eachStatement(
  db: Connection,
  text: string,
  visit: (step: Step) => undefined | false,
): void {
  let pos = skipTrivia(text, 0, true);
  db.prepareEach(text, pos, (p) => {
    const failed = "error" in p;
    // A command of the sqlite3 program is a line, with or without a semicolon.
    const [line = ""] = text.slice(pos).split("\n", 1);
    const command = failed ? dotCommand(line) : undefined;
    const next = command ? pos + line.length : failed ? statementEnd(text, pos) : p.tail;
    const prepared = failed ? undefined : p.statement;
    if (failed || prepared) {
      const step: Step = { start: pos, end: trimEnd(text, pos, next) };
      if (failed) step.error = command ? new SqliteError(command) : p.error;
      else if (prepared) step.prepared = prepared;
      let stop: boolean;
      try {
        stop = visit(step) === false;
      } finally {
        prepared?.finalize();
      }
      if (stop) return false;
    }
    pos = skipTrivia(text, Math.max(next, pos + 1), true);
    return pos;
  });
}

/** The tokens of a statement without its comments. */
export const significant = (text: string, start: number, end: number): Token[] =>
  tokenize(text, start, end).filter((t) => t.kind !== "comment");

const lower = (t: Token | undefined): string => (t?.kind === "word" ? t.text.toLowerCase() : "");

/**
 * What an ATTACH opens, and where the rest of it starts (`AS name`), or undefined if the
 * statement is no ATTACH of one text. SQLite reads a name there as text.
 */
export function attachment(tokens: Token[]): { file: string; rest: number } | undefined {
  if (lower(tokens[0]) !== "attach") return undefined;
  const at = lower(tokens[1]) === "database" ? 2 : 1;
  const [file, as] = tokens.slice(at);
  const name = file && textOf(file);
  return name !== undefined && as && lower(as) === "as"
    ? { file: name, rest: as.start }
    : undefined;
}

/**
 * Why a statement may not run, or undefined. The database is in memory and
 * ends with the run, but a file ATTACHed or written by VACUUM INTO lives in
 * the worker's memory file system, and the next run would find it. A site's own
 * databases are no files there (databases.ts).
 */
export function refusal(tokens: Token[]): string | undefined {
  const first = lower(tokens[0]);
  if (first === "vacuum" && tokens.some((t) => lower(t) === "into"))
    return "VACUUM INTO is not available: the database is in memory";
  if (first !== "attach") return undefined;
  return ["", ":memory:"].includes(attachment(tokens)?.file ?? "a file")
    ? undefined
    : "ATTACH is available only for ':memory:': the database is in memory";
}

/** CREATE, ALTER and DROP change a schema, ATTACH and DETACH which schemas there are. */
export function changesSchema(tokens: Token[]): boolean {
  return ["create", "alter", "drop", "attach", "detach"].includes(lower(tokens[0]));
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
