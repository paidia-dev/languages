/**
 * What SQLite says about a script without running it: a problem for each
 * statement it rejects, and the schema the script builds.
 *
 * A scratch database receives the script's schema statements (CREATE, ALTER,
 * DROP; `schemaOnly` for the ones that would run a query) so that later
 * statements prepare against the tables they use. Every other statement is
 * only prepared, never stepped: what the editor does on each pause in typing
 * cannot loop or change data.
 */
import { Connection, type Sqlite, type SqliteError, type Value } from "./engine.ts";
import {
  changesSchema,
  eachStatement,
  findName,
  messageOf,
  schemaOnly,
  significant,
} from "./script.ts";
import type { Token } from "./text.ts";

export interface Column {
  name: string;
  /** The declared type, "" if none. */
  type: string;
  notNull: boolean;
  /** Position in the primary key, 0 if not part of it. */
  primaryKey: number;
  default: string | null;
}

export interface Entry {
  kind: "table" | "view" | "index" | "trigger";
  name: string;
  /** The table an index or trigger belongs to. */
  table: string;
  columns: Column[];
  /** The statement that made it (offsets). */
  start: number;
  end: number;
}

/** Objects by `kind:lower-case name`, in creation order. */
export type Schema = ReadonlyMap<string, Entry>;

export interface Problem {
  start: number;
  end: number;
  message: string;
}

export interface Analysis {
  text: string;
  statements: { start: number; end: number }[];
  problems: Problem[];
  /** The schema after each schema statement, by where that statement ends. */
  steps: { end: number; schema: Schema }[];
  /** The schema at the end. */
  schema: Schema;
}

const keyOf = (kind: string, name: string) => `${kind}:${name.toLowerCase()}`;

const SCHEMA_QUERY = `
  select m.type, m.name, m.tbl_name, p.name, p.type, p."notnull", p.pk, p.dflt_value
  from (
    select type, name, tbl_name, rowid as id, 0 as temp from sqlite_master
    union all
    select type, name, tbl_name, rowid, 1 from sqlite_temp_master
  ) m
  left join pragma_table_info(m.name) p on m.type in ('table', 'view')
  where m.name not like 'sqlite\\_%' escape '\\'
  order by m.temp, m.id, p.cid`;

const VIRTUAL_QUERY = `
  select name from sqlite_master where type = 'table' and sql like 'create virtual table%'
  union all
  select name from sqlite_temp_master where type = 'table' and sql like 'create virtual table%'`;

const quote = (name: string) => `'${name.replaceAll("'", "''")}'`;

type Found = Omit<Entry, "start" | "end">;

/**
 * The objects of a database and their columns; not the shadow tables a
 * virtual table keeps its data in (FTS5's `t_data`, R-tree's `t_node`).
 * Only a table named after a virtual table is asked about: `pragma_table_list`
 * counts the columns of what it lists, which for deep views is slow.
 */
function readSchema(db: Connection): Map<string, Found> {
  const found = new Map<string, Found>();
  const rows: Value[][] = db.rows(SCHEMA_QUERY);
  for (const [kind, name, table, column, type, notNull, pk, dflt] of rows) {
    const k = String(kind) as Found["kind"];
    const key = keyOf(k, String(name));
    let entry = found.get(key);
    if (!entry) {
      entry = { kind: k, name: String(name), table: String(table), columns: [] };
      found.set(key, entry);
    }
    if (column !== null)
      entry.columns.push({
        name: String(column),
        type: String(type ?? ""),
        notNull: Number(notNull) === 1,
        primaryKey: Number(pk ?? 0),
        default: dflt === null || dflt === undefined ? null : String(dflt),
      });
  }
  const prefixes = db.rows(VIRTUAL_QUERY).map(([name]) => `${String(name).toLowerCase()}_`);
  for (const [key, entry] of found) {
    const name = entry.name.toLowerCase();
    if (entry.kind !== "table" || !prefixes.some((p) => name.startsWith(p))) continue;
    const [type] = db.rows(`select type from pragma_table_list(${quote(entry.name)})`)[0] ?? [];
    if (type === "shadow") found.delete(key);
  }
  return found;
}

const SYNTAX = /^near "([\s\S]*)": syntax error$/;
const NAMED =
  /^(?:no such [a-z ]+|ambiguous column name|unrecognized token|unknown database)\s*:\s*"?([\s\S]+?)"?$/;
const EXISTS = /^(?:table|index|view|trigger) (.+) already exists$/;

/**
 * The token of a statement that SQLite's error blames, or all of it. SQLite
 * gives the offset of the token for most errors (`sqlite3_error_offset`);
 * for the rest, the message names it.
 */
export function locate(
  text: string,
  start: number,
  end: number,
  error: SqliteError | string,
): Problem {
  const message = typeof error === "string" ? error : error.message;
  const tokens = significant(text, start, end);
  const first = tokens[0];
  const last = tokens.findLast((t) => t.text !== ";") ?? first;
  const whole = { start: first?.start ?? start, end: last?.end ?? end, message };
  const blame = (t: Token | undefined): Problem =>
    t ? { start: t.start, end: t.end, message } : whole;

  const at = typeof error === "string" ? undefined : error.at;
  if (at !== undefined) return blame(tokens.find((t) => t.end > at) ?? last);

  if (message === "incomplete input") return blame(last);

  const near = SYNTAX.exec(message)?.[1];
  if (near !== undefined) return blame(tokens.find((t) => t.text === near));

  const named = NAMED.exec(message)?.[1] ?? EXISTS.exec(message)?.[1];
  if (named) {
    if (message.startsWith("unrecognized token"))
      return blame(tokens.find((t) => t.text === named));
    // `t.col` and `main.t` blame the last part.
    const part = (named.split(".").pop() ?? named).replace(/^["`[]|["`\]]$/g, "").toLowerCase();
    return blame(findName(tokens, part));
  }
  return whole;
}

export function analyze(sqlite: Sqlite, text: string): Analysis {
  const db = new Connection(sqlite);
  const statements: Analysis["statements"] = [];
  const problems: Problem[] = [];
  const steps: Analysis["steps"] = [];
  let schema: Schema = new Map();
  try {
    eachStatement(db, text, (s) => {
      statements.push({ start: s.start, end: s.end });
      if (s.error !== undefined) {
        problems.push(locate(text, s.start, s.end, s.error));
        return;
      }
      const tokens = significant(text, s.start, s.end);
      if (!changesSchema(tokens)) return;
      try {
        db.exec(schemaOnly(text, tokens));
      } catch (thrown) {
        problems.push(locate(text, s.start, s.end, messageOf(thrown)));
        return;
      }
      let found: Map<string, Found>;
      try {
        found = readSchema(db);
      } catch (thrown) {
        // Reading a view's columns expands the views it uses, which SQLite caps
        // (`too many references`): keep the schema as it was.
        problems.push(locate(text, s.start, s.end, messageOf(thrown)));
        return;
      }
      const added = [...found.keys()].filter((k) => !schema.has(k));
      const removed = [...schema.keys()].filter((k) => !found.has(k));
      // A renamed table keeps the statement that made it.
      const renamed =
        added.length === 1 && removed.length === 1 ? schema.get(removed[0] ?? "") : undefined;
      const next = new Map<string, Entry>();
      for (const [key, entry] of found) {
        const was = schema.get(key) ?? (added.includes(key) ? renamed : undefined);
        next.set(key, { ...entry, start: was?.start ?? s.start, end: was?.end ?? s.end });
      }
      schema = next;
      steps.push({ end: s.end, schema });
    });
  } finally {
    db.close();
  }
  return { text, statements, problems, steps, schema };
}

/** The schema in force at an offset: what the schema statements before it made. */
export function schemaAt(analysis: Analysis, offset: number): Schema {
  let schema: Schema = new Map();
  for (const step of analysis.steps) {
    if (step.end > offset) break;
    schema = step.schema;
  }
  return schema;
}
