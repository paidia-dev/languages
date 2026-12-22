/**
 * Reads the values MiniZinc prints for the variables of a model (`--output-mode dzn`), for tables:
 *
 *   x = 3;
 *   shift = [Ann: day, Bob: night];
 *   grid =
 *   [| 1, 2
 *    | 3, 4
 *    |];
 *
 * A single value stays as it is written; an array becomes rows.
 */
export interface Variable {
  name: string;
  /** The value as MiniZinc writes it, on one line. */
  text: string;
  /** An array of one dimension: its indices, where they are not 1, 2, 3, …, and its values. */
  list?: { indices?: string[]; values: string[] };
  /** An array of two: its rows, with the names of rows and columns where MiniZinc writes them. */
  grid?: { columns?: string[]; rows: { index?: string; values: string[] }[] };
}

/** Where the token that starts at `i` ends: a string, or one character. */
function next(text: string, i: number): number {
  if (text[i] !== '"') return i + 1;
  for (let at = i + 1; at < text.length; at++) {
    if (text[at] === "\\") at++;
    else if (text[at] === '"') return at + 1;
  }
  return text.length;
}

/** `text` in parts, cut at `separator` where no bracket or string is open. */
export function split(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; ) {
    const c = text[i] as string;
    if (depth === 0 && text.startsWith(separator, i)) {
      parts.push(text.slice(from, i));
      i += separator.length;
      from = i;
      continue;
    }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    i = next(text, i);
  }
  parts.push(text.slice(from));
  return parts.map((part) => part.trim());
}

/** `index: value`, or a value alone. A `::` or a record's field is inside brackets. */
function indexed(text: string): [index: string | undefined, value: string] {
  const [first = "", ...rest] = split(text, ":");
  return rest.length > 0 ? [first, rest.join(":")] : [undefined, first];
}

function list(text: string): Variable["list"] {
  const inside = text.slice(1, -1).trim();
  if (inside === "") return { values: [] };
  const entries = split(inside, ",").map(indexed);
  // `[5: a, b, c]` counts on from 5.
  const [first] = entries;
  let indices: string[] | undefined;
  if (first?.[0] !== undefined) {
    const start = /^-?\d+$/.test(first[0]) ? Number(first[0]) : undefined;
    indices = entries.map(([index], i) => index ?? (start === undefined ? "" : String(start + i)));
  }
  return { values: entries.map(([, value]) => value), ...(indices ? { indices } : {}) };
}

function grid(text: string): Variable["grid"] {
  const inside = text.slice(2, -2).trim();
  if (inside === "") return { rows: [] };
  let lines = split(inside, "|").filter((line) => line !== "");
  // A first row of `a: b: c:` names the columns.
  let columns: string[] | undefined;
  if (lines[0]?.endsWith(":")) {
    columns = split(lines[0], ":").slice(0, -1);
    lines = lines.slice(1);
  }
  const rows = lines.map((line) => {
    const [index, rest] = indexed(line);
    return { values: split(rest, ","), ...(index === undefined ? {} : { index }) };
  });
  return { rows, ...(columns ? { columns } : {}) };
}

export function readValues(text: string): Variable[] {
  const variables: Variable[] = [];
  for (const statement of split(text, ";")) {
    const found = /^('[^']+'|\w+)\s*=\s*([\s\S]+)$/.exec(statement);
    if (!found) continue;
    const [, name = "", value = ""] = found;
    const variable: Variable = { name, text: value.replace(/\s*\n\s*/g, " ") };
    if (value.startsWith("[|") && value.endsWith("|]")) {
      const read = grid(value);
      if (read) variable.grid = read;
    } else if (value.startsWith("[") && value.endsWith("]")) {
      const read = list(value);
      if (read) variable.list = read;
    }
    variables.push(variable);
  }
  return variables;
}

/** The entries of an object that MiniZinc writes as JSON, each `"name" : value`. */
export const jsonEntries = (object: string) =>
  split(object.slice(1, -1), ",").filter((entry) => entry !== "");

/** The object that starts at `from` in a line of JSON, as it is written. */
export function objectAt(line: string, from: number): string {
  let depth = 0;
  for (let i = from; i < line.length; i = next(line, i)) {
    if (line[i] === "{") depth++;
    else if (line[i] === "}" && --depth === 0) return line.slice(from, i + 1);
  }
  return line.slice(from);
}

/** Reads the values of a solution that is written as JSON (`--output-mode json`). */
export function readJson(object: string): Variable[] {
  return jsonEntries(object).map((entry) => {
    const [name = "", ...value] = split(entry, ":");
    const text = value.join(":");
    const array = text.startsWith("[") ? list(text) : undefined;
    return { name: name.slice(1, -1), text, ...(array ? { list: array } : {}) };
  });
}
