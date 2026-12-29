/**
 * What SQLite says about a script without running it: a problem for each
 * statement it rejects, and the schema the script builds.
 *
 * A scratch database receives the script's schema statements (CREATE, ALTER,
 * DROP; `schemaOnly` for the ones that would run a query) and the databases it
 * ATTACHes, so that later statements prepare against the tables they use. Every other statement is
 * only prepared, never stepped: what the editor does on each pause in typing
 * cannot loop or change data.
 */
import { attach, type Databases, refused } from "./databases.ts";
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

/** A foreign key: some columns of a table that name a row of another, or of the same. */
export interface Reference {
  columns: string[];
  /** The table as the script writes it: it may not exist. */
  table: string;
}

export interface Entry {
  kind: "table" | "view" | "index" | "trigger";
  name: string;
  /** The database that holds it, by its name in the script: `main`, `temp` or an attached one's. */
  database: string;
  /** The table an index or trigger belongs to. */
  table: string;
  columns: Column[];
  /** Its foreign keys, in the order of their declaration. */
  references: Reference[];
  /** The statement that made it (offsets). */
  start: number;
  end: number;
}

/** Objects by `kind:lower-case name` (`shop.table:users` in an attached database), in creation order. */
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

const keyOf = (database: string, kind: string, name: string) =>
  `${database === "main" ? "" : `${database.toLowerCase()}.`}${kind}:${name.toLowerCase()}`;

const quote = (name: string) => `'${name.replaceAll("'", "''")}'`;
const identifier = (name: string) => `"${name.replaceAll('"', '""')}"`;

const schemaQuery = (database: string) => `
  select m.type, m.name, m.tbl_name, p.name, p.type, p."notnull", p.pk, p.dflt_value
  from ${identifier(database)}.sqlite_master m
  left join pragma_table_info(m.name, ${quote(database)}) p on m.type in ('table', 'view')
  where m.name not like 'sqlite\\_%' escape '\\'
  order by m.rowid, p.cid`;

// SQLite numbers the foreign keys of a table from the last to the first.
const referenceQuery = (database: string) => `
  select m.name, f.id, f."from", f."table"
  from ${identifier(database)}.sqlite_master m
  join pragma_foreign_key_list(m.name, ${quote(database)}) f
  where m.type = 'table'
  order by m.rowid, f.id desc, f.seq`;

const virtualQuery = (database: string) => `
  select name from ${identifier(database)}.sqlite_master
  where type = 'table' and sql like 'create virtual table%'`;

type Found = Omit<Entry, "start" | "end">;

/**
 * The objects of each database and their columns; not the shadow tables a
 * virtual table keeps its data in (FTS5's `t_data`, R-tree's `t_node`).
 * Only a table named after a virtual table is asked about: `pragma_table_list`
 * counts the columns of what it lists, which for deep views is slow.
 */
function readSchema(db: Connection): Map<string, Found> {
  const databases = db.rows("select name from pragma_database_list order by seq = 1, seq");
  return new Map(databases.flatMap(([name]) => [...readDatabase(db, String(name))]));
}

function readDatabase(db: Connection, database: string): Map<string, Found> {
  const found = new Map<string, Found>();
  const rows: Value[][] = db.rows(schemaQuery(database));
  for (const [kind, name, table, column, type, notNull, pk, dflt] of rows) {
    const k = String(kind) as Found["kind"];
    const key = keyOf(database, k, String(name));
    let entry = found.get(key);
    if (!entry) {
      entry = {
        kind: k,
        name: String(name),
        database,
        table: String(table),
        columns: [],
        references: [],
      };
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
  let last: unknown;
  for (const [name, id, column, table] of db.rows(referenceQuery(database))) {
    const references = found.get(keyOf(database, "table", String(name)))?.references;
    // Several columns of one key follow each other.
    if (last !== `${id} ${name}`) references?.push({ columns: [], table: String(table) });
    references?.at(-1)?.columns.push(String(column));
    last = `${id} ${name}`;
  }
  const prefixes = db
    .rows(virtualQuery(database))
    .map(([name]) => `${String(name).toLowerCase()}_`);
  for (const [key, entry] of found) {
    const name = entry.name.toLowerCase();
    if (entry.kind !== "table" || !prefixes.some((p) => name.startsWith(p))) continue;
    const list = `pragma_table_list(${quote(entry.name)}) where schema = ${quote(database)}`;
    const [type] = db.rows(`select type from ${list}`)[0] ?? [];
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

export function analyze(sqlite: Sqlite, text: string, databases: Databases = new Map()): Analysis {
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
      const reason = refused(tokens, databases);
      if (reason !== undefined) problems.push(locate(text, s.start, s.end, reason));
      if (reason !== undefined || !changesSchema(tokens)) return;
      try {
        if (!attach(db, text, tokens, databases)) db.exec(schemaOnly(text, tokens));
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
