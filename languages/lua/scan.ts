/**
 * What the editor reads from a Lua text without running it: where the cursor
 * is (a comment, a string, after `string.` or `:`), the names the chunk
 * declares with the fields of its tables, and the word under the pointer. A
 * light lexical scan, not a parser: completion has the names of every block.
 */

export interface Declared {
  name: string;
  kind: "function" | "variable" | "parameter";
  /** `function greet(name)` for a function. */
  signature?: string;
  /** 0-based. */
  line: number;
}

/** A place that declares a name, and what sees it there. */
interface Place extends Declared {
  /** The block of a local name, a parameter or a loop's variable; none for a global one. */
  block?: { start: number; end: number };
  /** Where the names of the statement end, and what they are given begins. */
  after: number;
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
 * and nothing in them looks like code. With `comments` the strings stay.
 */
export function blank(text: string, what: "all" | "comments" = "all"): string {
  const out = text.split("");
  for (const r of regions(text)) {
    if (what === "comments" && !text.startsWith("--", r.start)) continue;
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
/** `Dog`, `M.util`. */
const PATH = `${NAME}(?:\\s*\\.\\s*${NAME})*`;

/**
 * The path that ends `text`, before a `.` or `:`: `M.util` in `M.util.go`. "" for a value without a
 * path of its own, as in `f().x` and `t[1].x`.
 */
const pathBefore = (text: string): string =>
  new RegExp(`(?<![\\w:]|(?<!\\.)\\.)${NAME}(?:\\.${NAME})*$`)
    .exec(text)?.[0]
    .replace(/^_G\./, "") ?? "";

export interface Cursor {
  /** The letters typed so far. */
  prefix: string;
  /** Where the prefix starts. */
  start: number;
  /** `string` in `string.rep`: what is before a `.` or `:`, "" if it is no path (`pathBefore`). */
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
    const qualifier = pathBefore(text.slice(0, start - 1));
    return { prefix, start, qualifier, method: before === ":" };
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

/** The word under `offset` and, if a `.` or `:` precedes it, the path before that. */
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
  return (before === "." || before === ":") && text[start - 2] !== "."
    ? { word, start, end, qualifier: pathBefore(text.slice(0, start - 1)) }
    : { word, start, end };
}

const names = (list: string): string[] =>
  list
    .split(",")
    .map((n) => n.replace(/<\s*\w+\s*>/g, "").trim())
    .filter((n) => new RegExp(`^${NAME}$`).test(n));

/** The keywords that open a block, and those that close one: `while` and `for` have a `do`. */
export const OPENS: ReadonlySet<string> = new Set(["function", "if", "do", "repeat"]);
const CLOSES = new Set(["end", "until"]);

/** Where the block ends that `from` is in. */
function blockEnd(clean: string, from: number): number {
  const word = /\b[a-z]+\b/g;
  word.lastIndex = from;
  let depth = 0;
  for (let m = word.exec(clean); m; m = word.exec(clean)) {
    if (depth === 0 && /^(?:end|else|elseif)$/.test(m[0])) return m.index;
    if (depth === 0 && m[0] === "until") {
      // Its condition sees the names of the block.
      const line = clean.indexOf("\n", m.index);
      return line < 0 ? clean.length : line;
    }
    if (OPENS.has(m[0])) depth++;
    else if (CLOSES.has(m[0])) depth--;
  }
  return clean.length;
}

/** Every place that declares a name: functions, locals, parameters, loop variables, globals. */
function places(text: string): Place[] {
  const clean = blank(text);
  const found: Place[] = [];
  const lineOf = (offset: number) => {
    let line = 0;
    for (let i = 0; i < offset; i++) if (clean[i] === "\n") line++;
    return line;
  };
  /** The names that a match declares from `start` on, in the block that `inside` is in. */
  const add = (m: RegExpExecArray, d: Omit<Place, "line" | "after">) =>
    found.push({ ...d, line: lineOf(m.index), after: m.index + m[0].length });
  const block = (start: number, inside = start) => ({ start, end: blockEnd(clean, inside) });

  // function name(a, b), function t.name(a), function t:name(a), local function name(a)
  for (const m of clean.matchAll(
    new RegExp(
      `\\b(local\\s+)?function\\s+(${NAME}(?:\\s*[.:]\\s*${NAME})*)\\s*\\(([^)]*)\\)`,
      "g",
    ),
  )) {
    const full = (m[2] ?? "").replace(/\s+/g, "");
    const params = (m[3] ?? "").replace(/\s+/g, " ").trim();
    if (!/[.:]/.test(full))
      add(m, {
        name: full,
        kind: "function",
        signature: `function ${full}(${params})`,
        ...(m[1] ? { block: block(m.index) } : {}),
      });
    const end = m.index + m[0].length;
    const inside = block(end - (m[3] ?? "").length - 1, end);
    for (const p of names(params)) add(m, { name: p, kind: "parameter", block: inside });
    if (/:/.test(full)) add(m, { name: "self", kind: "parameter", block: inside });
  }
  // function (a, b): anonymous
  for (const m of clean.matchAll(/\bfunction\s*\(([^)]*)\)/g))
    for (const p of names(m[1] ?? ""))
      add(m, { name: p, kind: "parameter", block: block(m.index, m.index + m[0].length) });
  // name = function(a)
  for (const m of clean.matchAll(
    new RegExp(`(?<![^\\s;])(local\\s+)?(${NAME})\\s*=\\s*function\\s*\\(([^)]*)\\)`, "g"),
  ))
    add(m, {
      name: m[2] ?? "",
      kind: "function",
      signature: `function ${m[2]}(${(m[3] ?? "").replace(/\s+/g, " ").trim()})`,
      ...(m[1] ? { block: block(m.index) } : {}),
    });
  // local a, b <const> = …; global <const> a, b (5.5: the attribute may come first)
  for (const m of clean.matchAll(
    new RegExp(
      `\\b(local|global)\\s+(?!function\\b)(?:<\\s*\\w+\\s*>\\s*)?(${NAME}(?:\\s*<\\s*\\w+\\s*>)?(?:\\s*,\\s*${NAME}(?:\\s*<\\s*\\w+\\s*>)?)*)`,
      "g",
    ),
  ))
    for (const n of names(m[2] ?? ""))
      add(m, {
        name: n,
        kind: "variable",
        ...(m[1] === "local" ? { block: block(m.index) } : {}),
      });
  // for i = …, for k, v in …
  for (const m of clean.matchAll(
    new RegExp(`\\bfor\\s+(${NAME}(?:\\s*,\\s*${NAME})*)\\s*(?:=|\\bin\\b)`, "g"),
  ))
    for (const n of names(m[1] ?? "")) {
      const inside = /\bdo\b/.exec(clean.slice(m.index));
      const start = inside ? m.index + inside.index + inside[0].length : clean.length;
      add(m, { name: n, kind: "variable", block: block(m.index, start) });
    }
  // A global: name = … at the start of a statement.
  for (const m of clean.matchAll(new RegExp(`(?<=^|[;\\n])[ \\t]*(${NAME})[ \\t]*=(?!=)`, "g")))
    if (
      !/^(?:and|break|do|else|elseif|end|false|for|function|goto|if|in|local|nil|not|or|repeat|return|then|true|until|while)$/.test(
        m[1] ?? "",
      )
    )
      add(m, { name: m[1] ?? "", kind: "variable" });
  return found;
}

/** The names the chunk declares, each once: as a function if a place makes it one. */
export function declared(text: string): Declared[] {
  const found = new Map<string, Declared>();
  for (const { name, kind, signature, line } of places(text)) {
    const known = found.get(name);
    if (known && (known.kind === "function" || kind !== "function")) continue;
    found.set(name, { name, kind, ...(signature === undefined ? {} : { signature }), line });
  }
  return [...found.values()];
}

/**
 * The place that declares the name used at `offset`: the nearest one in a block around it, else the
 * global function or the one place that gives a global name its value.
 */
export function declaredAt(text: string, name: string, offset: number): Declared | undefined {
  const all = places(text).filter((p) => p.name === name);
  const local = all
    .filter(({ block }) => block && block.start <= offset && offset <= block.end)
    .sort((a, b) => (b.block?.start ?? 0) - (a.block?.start ?? 0))[0];
  if (local) {
    // In `local x = x` the second is another.
    const between = text.slice(local.after, Math.max(local.after, offset));
    const isGiven = local.kind === "variable" && /^\s*=[^\n;]*$/.test(between);
    return isGiven ? undefined : local;
  }
  const global = all.filter(({ block }) => !block);
  const made = global.find(({ kind }) => kind === "function");
  return made ?? (new Set(global.map(({ line }) => line)).size === 1 ? global[0] : undefined);
}

/** A field that the text gives a table. */
export interface Field {
  name: string;
  /** `function Dog:bark(times)` for a function. */
  signature?: string;
  /** 0-based. */
  line: number;
}

/** What the text says of its tables. */
export interface Tables {
  /**
   * The fields of the declared table with this path, those of its metatable too; `self` is the one
   * whose function `offset` is in.
   */
  fields(name: string, offset: number): Field[] | undefined;
  /** The functions that the text declares with a colon, whatever their table. */
  methods: Field[];
}

/** What the table constructor holds whose `{` is at `start` of `clean`: `{ name = 1, f = function … }`. */
function constructed(clean: string, start: number) {
  const fields: { name: string; at: number; after: number }[] = [];
  const token = new RegExp(`${NAME}|[^\\s]`, "g");
  token.lastIndex = start;
  let brackets = 0;
  let blocks = 0;
  let before = "";
  for (let m = token.exec(clean); m; m = token.exec(clean)) {
    const [word] = m;
    if (blocks === 0 && brackets === 1 && /^[{,;]$/.test(before)) {
      const equals = /^\s*=(?!=)\s*/.exec(clean.slice(token.lastIndex));
      if (equals && new RegExp(`^${NAME}$`).test(word))
        fields.push({ name: word, at: m.index, after: token.lastIndex + equals[0].length });
    }
    if (OPENS.has(word)) blocks++;
    else if (CLOSES.has(word)) blocks--;
    else if (/^[{([]$/.test(word)) brackets++;
    else if (/^[})\]]$/.test(word) && --brackets === 0) return { fields, end: token.lastIndex };
    before = word;
  }
  return { fields, end: clean.length };
}

/** A table by its path in the text (`Dog`, `M.util`), as `tables` gathers it. */
interface Table {
  /** `value` is the path that the field is given, as in `Dog.__index = Dog`. */
  fields: Map<string, Field & { value?: string }>;
  /** The path of its metatable, "" for one that the text does not name. */
  metatable?: string;
}

/**
 * The tables that the text declares: with a constructor (`Dog = { … }`, also inside `setmetatable`),
 * a function (`function Dog.wag()`, `function Dog:bark()`) or a field (`Dog.legs = 4`). One with a
 * metatable has the fields of the table that this names too; where the text does not say which that
 * is, it has every method of the text.
 */
export function tables(text: string): Tables {
  const clean = blank(text);
  const known = new Map<string, Table>();
  const methods = new Map<string, Field>();
  const table = (path: string) => {
    const it: Table = known.get(path) ?? { fields: new Map() };
    known.set(path, it);
    return it;
  };
  const lineOf = (offset: number) => clean.slice(0, offset).split("\n").length - 1;
  const tidy = (parameters = "") => parameters.replace(/\s+/g, " ").trim();
  const path = (written = "") => written.replace(/\s+/g, "");

  /** `function Dog:bark(times)`, in the order of the text. */
  const functions = [
    ...clean.matchAll(
      new RegExp(`\\bfunction\\s+(${PATH})\\s*([.:])\\s*(${NAME})\\s*\\(([^)]*)\\)`, "g"),
    ),
  ];
  /** The table that `name` is at `offset`: `self` is the one whose function it is in. */
  const owner = (name: string, offset: number) => {
    if (!/^self\b/.test(name)) return name;
    const holder = functions.findLast((m) => m.index < offset)?.[1];
    return holder && path(holder) + name.slice("self".length);
  };
  /** The table whose name is all of the value at `at`. */
  const named = (at: number) => {
    const value = new RegExp(`^(${PATH})(?!\\w|\\s*[.:([{"'])`).exec(clean.slice(at));
    return value ? owner(path(value[1]), at) : undefined;
  };

  /** Where the names of the fields in constructors are, which are no variables. */
  const inner = new Set<number>();
  /** Reads the value at `at`, which `holder` is given, if it is a constructor, also in `setmetatable`. */
  const assign = (holder: string, at: number) => {
    const call = /^setmetatable\s*\(\s*/.exec(clean.slice(at))?.[0] ?? "";
    const start = at + call.length;
    if (clean[start] !== "{") return;
    table(holder);
    const { fields, end } = constructed(clean, start);
    for (const field of fields) {
      inner.add(field.at);
      add(holder, field.name, field.at, field.after);
    }
    if (call) inherit(holder, end);
  };
  /** Adds the field `name` of `holder`, whose value starts at `after`. */
  const add = (holder: string, name: string, at: number, after: number) => {
    const { fields } = table(holder);
    const called = /^function\s*\(([^)]*)\)/.exec(clean.slice(after));
    const value = called ? undefined : named(after);
    if (called || !fields.has(name))
      fields.set(name, {
        name,
        line: lineOf(at),
        ...(called ? { signature: `function ${holder}.${name}(${tidy(called[1])})` } : {}),
        ...(value === undefined ? {} : { value }),
      });
    assign(`${holder}.${name}`, after);
  };
  /** Reads the metatable of `holder`, the second argument of `setmetatable`, from the comma at `at`. */
  const inherit = (holder: string, at: number) => {
    const comma = /^\s*,\s*/.exec(clean.slice(at));
    if (!comma) return;
    const start = at + comma[0].length;
    // No path of the text looks like this.
    const own = `${holder}()`;
    assign(own, start);
    table(holder).metatable = clean[start] === "{" ? own : (named(start) ?? "");
  };

  for (const m of clean.matchAll(
    new RegExp(`(?<![\\w.:])(${PATH})(?:\\s*<\\s*\\w+\\s*>)?\\s*=(?!=)\\s*`, "g"),
  )) {
    if (inner.has(m.index)) continue;
    const written = path(m[1]);
    const dot = written.lastIndexOf(".");
    const after = m.index + m[0].length;
    const holder = dot < 0 ? undefined : owner(written.slice(0, dot), m.index);
    if (dot < 0) assign(written, after);
    else if (holder !== undefined) add(holder, written.slice(dot + 1), m.index, after);
  }
  for (const m of clean.matchAll(
    new RegExp(`(?<![\\w.:])setmetatable\\s*\\(\\s*(${PATH})(?=\\s*,)`, "g"),
  )) {
    const holder = owner(path(m[1]), m.index);
    if (holder !== undefined) inherit(holder, m.index + m[0].length);
  }
  for (const { index, 1: written, 2: mark, 3: name = "", 4: parameters } of functions) {
    const holder = path(written);
    const signature = `function ${holder}${mark}${name}(${tidy(parameters)})`;
    const field = { name, signature, line: lineOf(index) };
    table(holder).fields.set(name, field);
    if (mark === ":") methods.set(name, field);
  }

  /** The fields of a table by their names, then those that its metatable gives it. */
  const all = (name: string, seen = new Set<string>()): ReadonlyMap<string, Field> => {
    const it = known.get(name);
    if (!it || seen.has(name)) return new Map();
    seen.add(name);
    const { fields, metatable } = it;
    if (metatable === undefined) return fields;
    const index = known.get(metatable)?.fields.get("__index");
    if (!index && metatable === `${name}()`) return fields;
    // A class whose `__index` the text does not set is taken for its own.
    const next = index ? index.value : metatable;
    const more = next !== undefined && known.has(next) ? all(next, seen) : methods;
    return new Map([...fields, ...[...more].filter(([field]) => !fields.has(field))]);
  };

  return {
    fields: (name, offset) => {
      const holder = owner(name, offset);
      return holder !== undefined && known.has(holder)
        ? [...all(holder).values()].map(({ name, signature, line }) => ({
            name,
            ...(signature === undefined ? {} : { signature }),
            line,
          }))
        : undefined;
    },
    methods: [...methods.values()],
  };
}
