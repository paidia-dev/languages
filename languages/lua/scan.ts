/**
 * What the editor reads from a Lua text without running it: where the cursor
 * is (a comment, a string, after `string.` or `:`), the names the chunk
 * declares, and the word under the pointer. A light lexical scan, not a
 * parser: a name is in scope everywhere, whichever block declared it.
 */

export interface Declared {
  name: string;
  kind: "function" | "variable" | "parameter";
  /** `function greet(name)` for a function. */
  signature?: string;
  /** 0-based. */
  line: number;
}

interface Region {
  start: number;
  end: number;
  /** Whether it ends with its terminator (a quote, `]]`); a line comment never does. */
  closed: boolean;
}

/** The comments and strings of `text`. */
function regions(text: string): Region[] {
  const found: Region[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const long = c === "-" || c === "[" ? /^(--)?\[(=*)\[/.exec(text.slice(i, i + 40)) : null;
    if (long) {
      const close = `]${long[2]}]`;
      const at = text.indexOf(close, i + long[0].length);
      const end = at < 0 ? text.length : at + close.length;
      found.push({ start: i, end, closed: at >= 0 });
      i = end;
    } else if (text.startsWith("--", i)) {
      const eol = text.indexOf("\n", i);
      const end = eol < 0 ? text.length : eol;
      found.push({ start: i, end, closed: false });
      i = end;
    } else if (text[i] === '"' || text[i] === "'") {
      const quote = text[i];
      let end = i + 1;
      while (end < text.length && text[end] !== quote && text[end] !== "\n") {
        if (text[end] === "\\") end++;
        end++;
      }
      const closed = text[end] === quote;
      end = Math.min(end + (closed ? 1 : 0), text.length);
      found.push({ start: i, end, closed });
      i = end;
    } else i++;
  }
  return found;
}

/**
 * `text` with the inside of every comment and string replaced by spaces
 * (newlines and string quotes stay), so that offsets and lines are unchanged
 * and nothing in them looks like code.
 */
export function blank(text: string): string {
  const out = text.split("");
  for (const r of regions(text)) {
    const isString = text[r.start] === '"' || text[r.start] === "'";
    const from = isString ? r.start + 1 : r.start;
    const to = isString && r.closed ? r.end - 1 : r.end;
    for (let k = from; k < to; k++) if (out[k] !== "\n") out[k] = " ";
  }
  return out.join("");
}

/** Whether `offset` is inside a comment or a string, so that typing there is text. */
export function inside(text: string, offset: number): boolean {
  return regions(text).some(
    (r) => r.start < offset && (offset < r.end || (offset === r.end && !r.closed)),
  );
}

const NAME = "[A-Za-z_][A-Za-z0-9_]*";

export interface Cursor {
  /** The letters typed so far. */
  prefix: string;
  /** Where the prefix starts. */
  start: number;
  /** `string` in `string.rep`: the name before a `.` or `:`. */
  qualifier?: string;
  /** After `:`: a method call. */
  method: boolean;
}

/** The completion context at `offset`, or `undefined` in a comment or string. */
export function cursorAt(text: string, offset: number): Cursor | undefined {
  if (inside(text, offset)) return undefined;
  let start = offset;
  while (start > 0 && /[A-Za-z0-9_]/.test(text[start - 1] ?? "")) start--;
  const prefix = text.slice(start, offset);
  const before = text[start - 1];
  if (before === "." || before === ":") {
    // `a..b` is concatenation, not a field.
    if (before === "." && text[start - 2] === ".") return { prefix, start, method: false };
    const name = new RegExp(`(${NAME})$`).exec(text.slice(0, start - 1))?.[1];
    return {
      prefix,
      start,
      ...(name === undefined ? {} : { qualifier: name }),
      method: before === ":",
    };
  }
  // A number such as `1.5` or a name that starts with a digit is not a name.
  if (/^[0-9]/.test(prefix)) return undefined;
  return { prefix, start, method: false };
}

export interface Required {
  /** The module's name, and where it is in the text. */
  module: string;
  start: number;
  end: number;
  /** `inspect` in `local inspect = require "inspect"`. */
  name?: string;
}

/** The `require` calls with a name written out, `require("mine.a")`, that the chunk makes. */
export function required(text: string): Required[] {
  const clean = blank(text);
  const call = new RegExp(
    `(?:\\b(${NAME})(?:\\s*<\\s*\\w+\\s*>)?\\s*=\\s*)?\\b(require)\\s*\\(?\\s*(["'])([^"'\\n]*)\\3`,
    "dg",
  );
  return [...text.matchAll(call)].flatMap((m) => {
    const [at] = m.indices?.[2] ?? [0];
    const [start, end] = m.indices?.[4] ?? [0, 0];
    // In a comment or a string, or a field of another table.
    if (!clean.startsWith("require", at) || /[.:]\s*$/.test(clean.slice(0, at))) return [];
    // In `local a, b = require "x"` the name before `=` is not the module's.
    const alone = !/,\s*$/.test(clean.slice(0, m.index));
    return [
      { module: m[4] ?? "", start, end, ...(m[1] === undefined || !alone ? {} : { name: m[1] }) },
    ];
  });
}

/** What is typed of a module's name at `offset`, inside the quotes of a `require`. */
export function requiredAt(text: string, offset: number): string | undefined {
  const start = text.lastIndexOf("\n", offset - 1) + 1;
  const typed = /\brequire\s*\(?\s*["']([^"']*)$/.exec(text.slice(start, offset));
  return typed && !inside(text, start + typed.index) ? typed[1] : undefined;
}

/** The word under `offset` and, if a `.` or `:` precedes it, the name before that. */
export function wordAt(
  text: string,
  offset: number,
): { word: string; start: number; end: number; qualifier?: string } | undefined {
  if (inside(text, offset)) return undefined;
  let start = offset;
  while (start > 0 && /[A-Za-z0-9_]/.test(text[start - 1] ?? "")) start--;
  let end = offset;
  while (end < text.length && /[A-Za-z0-9_]/.test(text[end] ?? "")) end++;
  const word = text.slice(start, end);
  if (!new RegExp(`^${NAME}$`).test(word)) return undefined;
  const before = text[start - 1];
  const name =
    (before === "." || before === ":") && text[start - 2] !== "."
      ? new RegExp(`(${NAME})$`).exec(text.slice(0, start - 1))?.[1]
      : undefined;
  return { word, start, end, ...(name === undefined ? {} : { qualifier: name }) };
}

const names = (list: string): string[] =>
  list
    .split(",")
    .map((n) => n.replace(/<\s*\w+\s*>/g, "").trim())
    .filter((n) => new RegExp(`^${NAME}$`).test(n));

/** The names the chunk declares: functions, locals, parameters, loop variables, globals. */
export function declared(text: string): Declared[] {
  const clean = blank(text);
  const found: Declared[] = [];
  const lineOf = (offset: number) => {
    let line = 0;
    for (let i = 0; i < offset; i++) if (clean[i] === "\n") line++;
    return line;
  };
  const add = (d: Declared) => {
    const known = found.find((f) => f.name === d.name);
    if (!known) found.push(d);
    else if (known.kind !== "function" && d.kind === "function") Object.assign(known, d);
  };

  // function name(a, b), function t.name(a), function t:name(a), local function name(a)
  for (const m of clean.matchAll(
    new RegExp(
      `\\b(local\\s+)?function\\s+(${NAME}(?:\\s*[.:]\\s*${NAME})*)\\s*\\(([^)]*)\\)`,
      "g",
    ),
  )) {
    const full = (m[2] ?? "").replace(/\s+/g, "");
    const line = lineOf(m.index ?? 0);
    const params = (m[3] ?? "").replace(/\s+/g, " ").trim();
    if (!/[.:]/.test(full))
      add({ name: full, kind: "function", signature: `function ${full}(${params})`, line });
    for (const p of names(params)) add({ name: p, kind: "parameter", line });
    if (/:/.test(full)) add({ name: "self", kind: "parameter", line });
  }
  // function (a, b): anonymous
  for (const m of clean.matchAll(/\bfunction\s*\(([^)]*)\)/g))
    for (const p of names(m[1] ?? ""))
      add({ name: p, kind: "parameter", line: lineOf(m.index ?? 0) });
  // name = function(a)
  for (const m of clean.matchAll(
    new RegExp(`(?:^|[\\s;])(?:local\\s+)?(${NAME})\\s*=\\s*function\\s*\\(([^)]*)\\)`, "g"),
  ))
    add({
      name: m[1] ?? "",
      kind: "function",
      signature: `function ${m[1]}(${(m[2] ?? "").replace(/\s+/g, " ").trim()})`,
      line: lineOf(m.index ?? 0),
    });
  // local a, b <const> = …; global <const> a, b (5.5: the attribute may come first)
  for (const m of clean.matchAll(
    new RegExp(
      `\\b(?:local|global)\\s+(?!function\\b)(?:<\\s*\\w+\\s*>\\s*)?(${NAME}(?:\\s*<\\s*\\w+\\s*>)?(?:\\s*,\\s*${NAME}(?:\\s*<\\s*\\w+\\s*>)?)*)`,
      "g",
    ),
  ))
    for (const n of names(m[1] ?? ""))
      add({ name: n, kind: "variable", line: lineOf(m.index ?? 0) });
  // for i = …, for k, v in …
  for (const m of clean.matchAll(
    new RegExp(`\\bfor\\s+(${NAME}(?:\\s*,\\s*${NAME})*)\\s*(?:=|\\bin\\b)`, "g"),
  ))
    for (const n of names(m[1] ?? ""))
      add({ name: n, kind: "variable", line: lineOf(m.index ?? 0) });
  // A global: name = … at the start of a statement.
  for (const m of clean.matchAll(new RegExp(`(?:^|[;\\n])[ \\t]*(${NAME})[ \\t]*=(?!=)`, "g")))
    if (
      !/^(?:and|break|do|else|elseif|end|false|for|function|goto|if|in|local|nil|not|or|repeat|return|then|true|until|while)$/.test(
        m[1] ?? "",
      )
    )
      add({ name: m[1] ?? "", kind: "variable", line: lineOf((m.index ?? 0) + 1) });
  return found;
}
