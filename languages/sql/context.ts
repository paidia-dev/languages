/**
 * Hover and completion for a script: what the name at the cursor stands for,
 * and what could be typed there, from the schema the script has built so far
 * (analysis.ts) and the statement the cursor is in.
 */
import { type Analysis, type Column, type Entry, schemaAt } from "./analysis.ts";
import { FUNCTIONS, KEYWORDS, TYPES } from "./keywords.ts";
import { significant } from "./script.ts";
import { nameOf, type Token, tokenize } from "./text.ts";

const RESERVED = new Set(KEYWORDS.map((k) => k.toLowerCase()));

/** A table a statement reads or writes, and the name it goes by there. */
export interface Reference {
  alias: string;
  table: string;
  /** The database it names: `shop.users`. */
  database?: string;
}

const lower = (t: Token | undefined): string => (t?.kind === "word" ? t.text.toLowerCase() : "");

/** The tables named after FROM, JOIN, INTO and UPDATE, with their aliases. */
export function references(tokens: Token[]): Reference[] {
  const found: Reference[] = [];
  /** `[schema.]name [[AS] alias]` at `at`; the index after it. */
  const item = (at: number): number => {
    const first = tokens[at];
    if (!first || nameOf(first) === undefined) return at;
    let name = nameOf(first) ?? "";
    let database: string | undefined;
    let i = at + 1;
    const second = tokens[i + 1];
    if (tokens[i]?.text === "." && second && nameOf(second) !== undefined) {
      database = name;
      name = nameOf(second) ?? name;
      i += 2;
    }
    let alias = name;
    const next = tokens[i];
    if (lower(next) === "as" && tokens[i + 1] && nameOf(tokens[i + 1] as Token) !== undefined) {
      alias = nameOf(tokens[i + 1] as Token) ?? name;
      i += 2;
    } else if (
      next &&
      nameOf(next) !== undefined &&
      !(next.kind === "word" && RESERVED.has(lower(next)))
    ) {
      alias = nameOf(next) ?? name;
      i++;
    }
    found.push({ alias, table: name, ...(database === undefined ? {} : { database }) });
    return i;
  };
  for (let i = 0; i < tokens.length; i++) {
    const word = lower(tokens[i]);
    if (!["from", "join", "into", "update"].includes(word)) continue;
    let at = item(i + 1);
    while (word === "from" && tokens[at]?.text === ",") at = item(at + 1);
    i = Math.max(i, at - 1);
  }
  return found;
}

const isRelation = (e: Entry) => e.kind === "table" || e.kind === "view";

/** Whether an entry is the table or view that a reference names. */
const isNamed = (e: Entry, { table, database }: Omit<Reference, "alias">) =>
  isRelation(e) &&
  e.name.toLowerCase() === table &&
  (database === undefined || e.database.toLowerCase() === database);

/** The table or view a name stands for in a statement: an alias first, then the schema's. */
function resolve(name: string, refs: Reference[], entries: Entry[]): Entry | undefined {
  const reference = refs.find((r) => r.alias === name) ?? { table: name };
  return entries.find((e) => isNamed(e, reference));
}

/** The tables and views of the database a name stands for. */
const inDatabase = (name: string, entries: Entry[]): Entry[] =>
  entries.filter((e) => isRelation(e) && e.database.toLowerCase() === name);

/** The statement a cursor is in: after its start, up to its end (a `;` included). */
function statementAt(analysis: Analysis, offset: number) {
  return analysis.statements.find((s) => s.start <= offset && offset <= s.end);
}

function declared(column: Column): string {
  const parts = [column.type || "no declared type"];
  if (column.primaryKey > 0) parts.push("primary key");
  if (column.notNull) parts.push("not null");
  if (column.default !== null) parts.push(`default ${column.default}`);
  return parts.join(", ");
}

function columnHover(table: Entry, column: Column): string {
  return `**column** \`${table.name}.${column.name}\`: ${declared(column)}`;
}

function tableHover(table: Entry): string {
  const columns = table.columns.map((c) => `- \`${c.name}\`: ${declared(c)}`);
  return [`**${table.kind}** \`${table.name}\``, ...columns].join("\n");
}

/** What the name under the cursor stands for: tables and columns, or the tables of a database. */
function namedAt(analysis: Analysis, offset: number) {
  const st = statementAt(analysis, offset);
  if (!st) return undefined;
  const tokens = significant(analysis.text, st.start, st.end);
  const at = tokens.findIndex(
    (t) => t.start <= offset && offset <= t.end && nameOf(t) !== undefined,
  );
  const token = tokens[at];
  const name = token ? nameOf(token) : undefined;
  if (!token || name === undefined) return undefined;
  // The schema once this statement has run: hovering inside CREATE TABLE finds the table.
  const entries = [...schemaAt(analysis, st.end).values()];
  const refs = references(tokens);
  const one = (table: Entry, column?: Column) => ({ name, found: [{ table, column }], held: [] });

  const before = tokens[at - 1];
  const qualifier = before?.text === "." && at >= 2 ? nameOf(tokens[at - 2] as Token) : undefined;
  if (qualifier !== undefined) {
    const table = resolve(qualifier, refs, entries);
    const column = table?.columns.find((c) => c.name.toLowerCase() === name);
    if (table && column) return one(table, column);
    // `main.users`: a table behind a schema name.
    const behind = entries.find((e) => isNamed(e, { table: name, database: qualifier }));
    return behind && one(behind);
  }

  const table = resolve(name, refs, entries);
  if (table) return one(table);

  const scope = refs.length
    ? refs.flatMap((r) => entries.filter((e) => isNamed(e, r)))
    : entries.filter(isRelation);
  const found = scope.flatMap((t) =>
    t.columns.filter((c) => c.name.toLowerCase() === name).map((column) => ({ table: t, column })),
  );
  return { name, found, held: found.length ? [] : inDatabase(name, entries) };
}

/** What the name under the cursor is, as Markdown, or null. */
export function hover(analysis: Analysis, offset: number): string | null {
  const named = namedAt(analysis, offset);
  if (!named) return null;
  const { name, found, held } = named;
  if (found.length)
    return found
      .map(({ table, column }) => (column ? columnHover(table, column) : tableHover(table)))
      .join("\n\n");
  return held.length
    ? [`**database** \`${name}\``, ...held.map((e) => `- ${e.kind} \`${e.name}\``)].join("\n")
    : null;
}

/**
 * Where the script creates the table, view or column under the cursor. A column that was added
 * later has its table's place; what an ATTACHed database holds has none.
 */
export function definition(analysis: Analysis, offset: number): Token[] {
  return (namedAt(analysis, offset)?.found ?? []).flatMap(({ table, column }) => {
    const tokens = significant(analysis.text, table.start, table.end);
    const isCalled = (name: string) => (t: Token) => nameOf(t) === name.toLowerCase();
    const at = tokens.findIndex(isCalled(table.name));
    if (at < 0) return [];
    const rest = tokens.slice(at + 1);
    const named = column ? rest.filter(isCalled(column.name)) : [];
    // `day` in `(day date, date text)`: a column begins the list, or comes after a comma.
    const first = named.find((t) => ["(", ","].includes(rest[rest.indexOf(t) - 1]?.text ?? ""));
    return [first ?? named[0] ?? (tokens[at] as Token)];
  });
}

export interface Completion {
  label: string;
  kind: number;
  detail?: string;
}

// LSP's CompletionItemKind.
const FUNCTION = 3;
const FIELD = 5;
const CLASS = 7;
const MODULE = 9;
const KEYWORD = 14;
const FILE = 17;
const TYPE = 25;

const KEYWORD_ITEMS: Completion[] = [
  ...KEYWORDS.map((label) => ({ label, kind: KEYWORD })),
  ...TYPES.map((label) => ({ label, kind: TYPE, detail: "type" })),
  ...FUNCTIONS.map(([name, signature]) => ({
    label: name,
    kind: FUNCTION,
    detail: signature,
  })),
];

/** What could be typed at an offset; `databases` are those the script may ATTACH. */
export function complete(
  analysis: Analysis,
  offset: number,
  databases: readonly string[] = [],
): Completion[] {
  const { text } = analysis;
  // An unfinished statement goes on past its last token, through whitespace.
  const last = analysis.statements.findLast((s) => s.start <= offset);
  const open =
    last &&
    last.end < offset &&
    !text.slice(last.start, last.end).endsWith(";") &&
    !text.slice(last.end, offset).trim();
  const st = open ? last : statementAt(analysis, offset);
  const from = st?.start ?? offset;
  const all = tokenize(text, from, st ? Math.max(st.end, offset) : offset);
  // No names in a string or a comment.
  const inside = all.find((t) =>
    t.kind === "comment"
      ? t.start < offset && offset <= t.end
      : t.kind === "string" &&
        t.start < offset &&
        (offset < t.end || !/^'(?:[^']|'')*'$/.test(t.text)),
  );
  const tokens = all.filter((t) => t.kind !== "comment");
  const entries = [...schemaAt(analysis, from).values()];
  const relations = entries.filter(isRelation);
  const refs = references(tokens);

  // The word being typed ends at the cursor; what is before it may be `qualifier.`.
  const upto = tokens.filter((t) => t.start < offset);
  const typing = upto.at(-1);
  const word = typing && typing.end >= offset && nameOf(typing) !== undefined ? typing : undefined;
  const before = word || inside ? upto.slice(0, -1) : upto;
  // The file of an ATTACH, with its quotes unless they are there.
  if (/^attach( database)?$/.test(before.map(lower).join(" ")) && inside?.kind !== "comment") {
    const quote = inside ? "" : "'";
    return databases.map((name) => ({
      label: `${quote}${name}${quote}`,
      kind: FILE,
      detail: "database",
    }));
  }
  if (inside) return [];
  if (before.at(-1)?.text === ".") {
    const q = before.at(-2);
    const qualifier = (q && nameOf(q)) ?? "";
    const table = resolve(qualifier, refs, entries);
    if (!table)
      return inDatabase(qualifier, entries).map((e) => ({
        label: e.name,
        kind: CLASS,
        detail: e.kind,
      }));
    return table.columns.map((c) => ({
      label: c.name,
      kind: FIELD,
      detail: `${table.name}: ${c.type || "no declared type"}`,
    }));
  }

  const scope = refs.length
    ? refs.flatMap((r) => relations.filter((e) => isNamed(e, r)))
    : relations;
  const seen = new Set<string>();
  const columns: Completion[] = [];
  for (const table of scope)
    for (const c of table.columns) {
      const key = `${table.name}.${c.name}`.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      columns.push({
        label: c.name,
        kind: FIELD,
        detail: `${table.name}: ${c.type || "no declared type"}`,
      });
    }
  const tables = relations.map((e) => ({ label: e.name, kind: CLASS, detail: e.kind }));
  const attached = new Set(relations.map((e) => e.database));
  const names = [...attached].filter((name) => name !== "main" && name !== "temp");
  return [
    ...columns,
    ...tables,
    ...names.map((label) => ({ label, kind: MODULE, detail: "database" })),
    ...KEYWORD_ITEMS,
  ];
}
