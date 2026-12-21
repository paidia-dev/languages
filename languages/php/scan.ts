/**
 * What the editor reads from a PHP text without running it: which parts are
 * code (not HTML, a comment or a text), the word under the pointer, what the
 * cursor completes, and the names the text declares. A light lexical scan, not
 * a parser: it works on a text that does not compile, and a name is in scope
 * everywhere, whichever block declared it. Errors are PHP's own to find
 * (lsp.ts).
 */

const NAME = "[A-Za-z_\\x80-\\uffff][A-Za-z0-9_\\x80-\\uffff]*";
const TYPE = `\\??\\\\?${NAME}(?:\\\\${NAME})*`;
const WORD = /[A-Za-z0-9_\x80-\uffff]/;

/**
 * `text` with everything that is not code replaced by spaces: HTML, comments
 * and the inside of texts. Line breaks and quotes stay, so offsets and lines
 * are unchanged. A variable inside a double-quoted text or a heredoc stays
 * too: it is code.
 */
export function blank(text: string): string {
  const out = text.split("");
  const hide = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (out[i] !== "\n") out[i] = " ";
  };
  /** Hides a text that expands variables, but for `$name` and what follows it. */
  const hideExpanding = (from: number, to: number) => {
    let at = from;
    const variable = new RegExp(`\\\\[\\s\\S]|\\$${NAME}(?:\\??->${NAME})?`, "g");
    variable.lastIndex = from;
    for (let m = variable.exec(text); m && m.index < to; m = variable.exec(text)) {
      if (m[0].startsWith("\\")) continue;
      hide(at, m.index);
      at = Math.min(m.index + m[0].length, to);
    }
    hide(at, to);
  };
  let i = 0;
  while (i < text.length) {
    // HTML, up to an opening tag.
    const open = /<\?(?:php(?=\s|$)|=)/i.exec(text.slice(i));
    if (!open) {
      hide(i, text.length);
      break;
    }
    const code = i + open.index + open[0].length;
    hide(i, code);
    i = code;
    // Code, up to the closing tag.
    while (i < text.length) {
      const c = text[i];
      if (text.startsWith("?>", i)) {
        hide(i, i + 2);
        i += 2;
        break;
      }
      if (text.startsWith("/*", i)) {
        const at = text.indexOf("*/", i + 2);
        const end = at < 0 ? text.length : at + 2;
        hide(i, end);
        i = end;
      } else if (text.startsWith("//", i) || (c === "#" && text[i + 1] !== "[")) {
        // A closing tag ends the comment's line too.
        const rest = /\n|\?>/.exec(text.slice(i));
        const end = rest ? i + rest.index : text.length;
        hide(i, end);
        i = end;
      } else if (c === "'" || c === '"' || c === "`") {
        let end = i + 1;
        while (end < text.length && text[end] !== c) end += text[end] === "\\" ? 2 : 1;
        end = Math.min(end, text.length);
        if (c === "'") hide(i + 1, end);
        else hideExpanding(i + 1, end);
        i = end + 1;
      } else if (text.startsWith("<<<", i)) {
        const start = new RegExp(`^<<<[ \\t]*(['"]?)(${NAME})\\1\\r?\\n`).exec(text.slice(i));
        if (!start) {
          i += 3;
          continue;
        }
        const body = i + start[0].length;
        const close = new RegExp(`(?:^|\\n)[ \\t]*${start[2]}(?![A-Za-z0-9_])`).exec(
          text.slice(body - 1),
        );
        const end = close ? body - 1 + close.index + close[0].length : text.length;
        hide(i, body);
        if (start[1] === "'") hide(body, end);
        else hideExpanding(body, end);
        i = end;
      } else i++;
    }
  }
  return out.join("");
}

/** Whether what is typed at `offset` is code. */
export function isCode(text: string, offset: number): boolean {
  // A letter put there stays if it is.
  const probe = `${text.slice(0, offset)}x${text.slice(offset)}`;
  return blank(probe)[offset] === "x";
}

export type Access = "->" | "::";

export interface Word {
  word: string;
  /** Whether a `$` precedes it. */
  variable: boolean;
  /** `->` (also `?->`) or `::` before it, and what is before that: `$this`, `Name`, or nothing known. */
  access?: { operator: Access; receiver?: string };
}

/** What is before the word (and its `$`) that starts at `start`. */
function accessAt(code: string, start: number): Word["access"] {
  const before = code.slice(0, start);
  const operator = /(\??->|::)\s*$/.exec(before);
  if (!operator) return undefined;
  const receiver = new RegExp(`(\\$?(?:${NAME}|\\\\)+)\\s*$`).exec(
    before.slice(0, operator.index),
  )?.[1];
  // `$a->b->` is a property of an object whose class nothing says.
  const chained =
    receiver !== undefined &&
    /(?:->|::)\s*$/.test(before.slice(0, operator.index).trimEnd().slice(0, -receiver.length));
  return {
    operator: operator[1] === "::" ? "::" : "->",
    ...(receiver === undefined || chained ? {} : { receiver }),
  };
}

function describe(code: string, start: number, end: number): Word {
  const variable = code[start - 1] === "$";
  const access = accessAt(code, variable ? start - 1 : start);
  return { word: code.slice(start, end), variable, ...(access ? { access } : {}) };
}

/** The word under `offset`, if it is code. */
export function wordAt(text: string, offset: number): Word | undefined {
  const code = blank(text);
  let start = offset;
  while (start > 0 && WORD.test(code[start - 1] ?? "")) start--;
  let end = offset;
  while (end < code.length && WORD.test(code[end] ?? "")) end++;
  if (start === end || /[0-9]/.test(code[start] ?? "")) return undefined;
  return describe(code, start, end);
}

/** What is being typed at `offset`: the word so far, which may be empty. */
export function cursorAt(text: string, offset: number): Word | undefined {
  // What is in a double-quoted text after `$` is code; elsewhere in it nothing is.
  const code = blank(text);
  let start = offset;
  while (start > 0 && WORD.test(code[start - 1] ?? "")) start--;
  if (start === offset) {
    // `$` alone in a text is not a variable yet, but is about to be.
    const dollar = text[offset - 1] === "$" && blank(`${text.slice(0, offset)}x`)[offset] === "x";
    if (dollar) return { word: "", variable: true };
    if (!isCode(text, offset)) return undefined;
  }
  if (/[0-9]/.test(code[start] ?? "") && start < offset) return undefined;
  return describe(code, start, offset);
}

export interface Declared {
  name: string;
  kind: "function" | "class" | "constant" | "variable";
  /** The declaration as the text has it, without its body. */
  signature: string;
  /** From 0. */
  line: number;
}

export interface Member {
  name: string;
  kind: "method" | "property" | "constant" | "case";
  signature: string;
  isStatic: boolean;
  line: number;
}

export interface DeclaredClass extends Declared {
  kind: "class";
  /** The classes, interfaces and traits it extends, implements or uses, without namespaces. */
  parents: string[];
  members: Member[];
  /** Where its body is, in `text`. */
  start: number;
  end: number;
}

export interface Declarations {
  names: Declared[];
  classes: DeclaredClass[];
}

/** The offset after the bracket that closes the one at `open`. */
function closing(code: string, open: number): number {
  const pairs: Record<string, string> = { "(": ")", "{": "}", "[": "]" };
  const from = code[open] ?? "";
  const to = pairs[from];
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === from) depth++;
    else if (code[i] === to && --depth === 0) return i + 1;
  }
  return code.length;
}

/** `code` with what is between `open` and `close` replaced by spaces. */
function flatten(code: string, open: string, close: string): string {
  let depth = 0;
  return code
    .split("")
    .map((c) => {
      if (c === close) depth--;
      const hidden = depth > 0 && c !== "\n";
      if (c === open) depth++;
      return hidden ? " " : c;
    })
    .join("");
}

/** `Vendor\Thing` and `\Thing` as `Thing`. */
export const shortName = (name: string): string => name.slice(name.lastIndexOf("\\") + 1);

/** What `text` declares. */
export function declarations(text: string): Declarations {
  const code = blank(text);
  const breaks: number[] = [];
  for (let i = 0; i < code.length; i++) if (code[i] === "\n") breaks.push(i);
  const lineOf = (offset: number) => {
    let low = 0;
    let high = breaks.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((breaks[middle] ?? 0) < offset) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  const tidy = (from: number, to: number) => text.slice(from, to).replace(/\s+/g, " ").trim();
  /** The end of a function's declaration whose parameters open at `open`: before its body. */
  const header = (open: number): number => {
    const after = closing(code, open);
    const type = /^\s*:\s*[^;{=]+/.exec(code.slice(after));
    return after + (type ? type[0].trimEnd().length : 0);
  };

  const classes: DeclaredClass[] = [];
  const names: Declared[] = [];
  const kinds = new RegExp(
    `(?<![$>:A-Za-z0-9_])((?:(?:abstract|final|readonly)\\s+)*(?:class|interface|trait|enum))\\s+(${NAME})([^{;(]*)\\{`,
    "g",
  );
  for (const m of code.matchAll(kinds)) {
    if (/^(?:extends|implements)$/i.test(m[2] ?? "")) continue;
    const start = m.index + m[0].length - 1;
    const end = closing(code, start);
    // Members are at the body's own level: hide what is nested in it.
    const own = flatten(code.slice(start + 1, end - 1), "{", "}");
    const fields = flatten(own, "(", ")");
    const at = (offset: number) => start + 1 + offset;
    const members: Member[] = [];
    const parents = [...(m[3] ?? "").matchAll(new RegExp(`\\\\?(?:${NAME}\\\\)*${NAME}`, "g"))]
      .map((p) => shortName(p[0]))
      .filter((p) => !/^(?:extends|implements|int|string)$/i.test(p));
    for (const u of own.matchAll(/(?:^|[;{}])\s*use\s+([^;{]+)/g))
      parents.push(...(u[1] ?? "").split(",").map((p) => shortName(p.trim())));
    const words = "((?:(?:public|protected|private|static|abstract|final|readonly|var)\\s+)*)";
    for (const f of own.matchAll(new RegExp(`${words}function\\s+&?\\s*(${NAME})\\s*\\(`, "g"))) {
      const open = at(f.index + f[0].length - 1);
      const name = f[2] ?? "";
      members.push({
        name,
        kind: "method",
        signature: tidy(at(f.index), header(open)),
        isStatic: /\bstatic\b/.test(f[1] ?? ""),
        line: lineOf(open),
      });
      if (name.toLowerCase() !== "__construct") continue;
      // Promoted parameters are properties.
      const list = code.slice(open + 1, closing(code, open) - 1);
      const promoted = new RegExp(
        `((?:(?:public|protected|private|readonly|final)(?:\\(set\\))?\\s+)+(?:[^$,()]*\\s)?)\\$(${NAME})`,
        "g",
      );
      for (const p of list.matchAll(promoted))
        members.push({
          name: p[2] ?? "",
          kind: "property",
          signature: tidy(open + 1 + p.index, open + 1 + p.index + p[0].length),
          isStatic: false,
          line: lineOf(open + 1 + p.index + p[0].length),
        });
    }
    const property =
      "((?:(?:public|protected|private|static|readonly|final|abstract|var)(?:\\(set\\))?\\s+)+)";
    for (const p of fields.matchAll(new RegExp(`${property}(?:[^$;(){}=]*\\s)?\\$(${NAME})`, "g")))
      members.push({
        name: p[2] ?? "",
        kind: "property",
        signature: tidy(at(p.index), at(p.index + p[0].length)),
        isStatic: /\bstatic\b/.test(p[1] ?? ""),
        line: lineOf(at(p.index + p[0].length)),
      });
    const constant = new RegExp(`${words}const\\s+(?:[^=;(){}]*\\s)?(${NAME})\\s*=[^;]*`, "g");
    for (const c of fields.matchAll(constant))
      members.push({
        name: c[2] ?? "",
        kind: "constant",
        signature: tidy(at(c.index), at(c.index + c[0].length)),
        isStatic: true,
        line: lineOf(at(c.index + c[0].length)),
      });
    if (/enum$/.test(m[1] ?? "")) {
      parents.push(/^\s*:/.test(m[3] ?? "") ? "BackedEnum" : "UnitEnum");
      for (const c of fields.matchAll(new RegExp(`(?:^|[;{}\\s])(case\\s+(${NAME})[^;]*)`, "g"))) {
        const from = at(c.index + c[0].length - (c[1] ?? "").length);
        members.push({
          name: c[2] ?? "",
          kind: "case",
          signature: tidy(from, from + (c[1] ?? "").length),
          isStatic: true,
          line: lineOf(from),
        });
      }
    }
    classes.push({
      name: m[2] ?? "",
      kind: "class",
      signature: tidy(m.index, start),
      line: lineOf(start),
      parents,
      members,
      start,
      end,
    });
  }

  const add = (d: Declared) => {
    if (!names.some((n) => n.kind === d.kind && n.name === d.name)) names.push(d);
  };
  const insideClass = (offset: number) => classes.some((c) => c.start < offset && offset < c.end);
  for (const f of code.matchAll(
    new RegExp(`(?<![$>:A-Za-z0-9_])function\\s+&?\\s*(${NAME})\\s*\\(`, "g"),
  )) {
    if (insideClass(f.index)) continue;
    const open = f.index + f[0].length - 1;
    add({
      name: f[1] ?? "",
      kind: "function",
      signature: tidy(f.index, header(open)),
      line: lineOf(f.index),
    });
  }
  for (const c of code.matchAll(
    new RegExp(`(?:^|[;{}\\n])\\s*(const\\s+(${NAME})\\s*=[^;]*)`, "g"),
  )) {
    const from = c.index + c[0].length - (c[1] ?? "").length;
    if (!insideClass(from))
      add({
        name: c[2] ?? "",
        kind: "constant",
        signature: tidy(from, from + (c[1] ?? "").length),
        line: lineOf(from),
      });
  }
  for (const v of code.matchAll(new RegExp(`(?<!::)\\$(${NAME})`, "g")))
    if (v[1] !== "this")
      add({ name: v[1] ?? "", kind: "variable", signature: `$${v[1]}`, line: lineOf(v.index) });
  return { names, classes };
}

/**
 * The class of what is before `->` or `::` at `offset`, by name, if the text
 * says it plainly: `$this`, `self`, `static`, `parent`, a class's name, a
 * variable last given `new Name` (or an enum's case), or one declared with a
 * type (a parameter, a `catch`).
 */
export function classOf(
  text: string,
  offset: number,
  receiver: string,
  classes: DeclaredClass[],
): string | undefined {
  const own = classes.findLast((c) => c.start < offset && offset <= c.end);
  if (/^(?:\$this|self|static)$/i.test(receiver)) return own?.name;
  if (/^parent$/i.test(receiver)) return own?.parents[0];
  if (!receiver.startsWith("$")) return shortName(receiver);
  const code = blank(text).slice(0, offset);
  const name = receiver.slice(1);
  const said = new RegExp(
    `\\$${name}\\s*=\\s*\\(?\\s*(?:new\\s+(${TYPE})|(${TYPE})::${NAME}\\s*;)|(${TYPE})\\s+&?(?:\\.\\.\\.)?\\$${name}(?![A-Za-z0-9_])`,
    "g",
  );
  let found: string | undefined;
  for (const m of code.matchAll(said)) {
    const type = m[1] ?? m[2] ?? m[3] ?? "";
    if (
      !/^(?:echo|print|return|case|and|or|xor|instanceof|new|clone|yield|throw|as|global|static|in|public|private|protected|readonly|var)$/i.test(
        type,
      )
    )
      found = shortName(type.replace(/^\?/, ""));
  }
  if (found && /^(?:self|static)$/i.test(found)) return own?.name;
  return found;
}
