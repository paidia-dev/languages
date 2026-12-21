/**
 * The names of a WebAssembly text and where they are declared, read from its
 * tokens alone: hover, completion and go to definition work while the text
 * does not parse.
 */

export interface Token {
  type: "open" | "close" | "word" | "string";
  text: string;
  start: number;
  end: number;
}

/** Whether `offset` is in a comment: past its `;;` or `(;`, up to its end. */
export function inComment(source: string, offset: number): boolean {
  let last = 0;
  for (const { start, end } of tokens(source)) {
    if (start >= offset) break;
    last = end;
  }
  for (let at = last; at < offset; ) {
    const line = source.startsWith(";;", at);
    if (!line && !source.startsWith("(;", at)) {
      at++;
      continue;
    }
    const next = line ? source.indexOf("\n", at) : commentEnd(source, at);
    const closed = !line && source.slice(at, next).endsWith(";)");
    const end = next < 0 ? source.length : next;
    if (offset > at + 1 && (closed ? offset < end : offset <= end)) return true;
    at = end;
  }
  return false;
}

/** Every token but the comments; an unclosed string or comment ends with the text. */
export function tokens(source: string): Token[] {
  const found: Token[] = [];
  let at = 0;
  while (at < source.length) {
    const char = source.charAt(at);
    const start = at;
    if (/\s/.test(char)) at++;
    else if (source.startsWith(";;", at)) {
      const end = source.indexOf("\n", at);
      at = end < 0 ? source.length : end;
    } else if (source.startsWith("(;", at)) at = commentEnd(source, at);
    else {
      let type: Token["type"] = "word";
      if (char === "(" || char === ")") {
        type = char === "(" ? "open" : "close";
        at++;
      } else if (char === '"') {
        type = "string";
        at = stringEnd(source, at);
      } else {
        at++;
        while (at < source.length && !/[\s()";]/.test(source.charAt(at))) at++;
      }
      found.push({ type, text: source.slice(start, at), start, end: at });
    }
  }
  return found;
}

function stringEnd(source: string, start: number): number {
  for (let at = start + 1; at < source.length; at++) {
    const char = source.charAt(at);
    if (char === "\\") at++;
    else if (char === '"') return at + 1;
    else if (char === "\n") return at;
  }
  return source.length;
}

function commentEnd(source: string, start: number): number {
  let depth = 0;
  for (let at = start; at < source.length; at++) {
    if (source.startsWith("(;", at)) {
      depth++;
      at++;
    } else if (source.startsWith(";)", at)) {
      depth--;
      at++;
      if (depth === 0) return at + 1;
    }
  }
  return source.length;
}

export type Kind =
  | "func"
  | "param"
  | "local"
  | "label"
  | "global"
  | "memory"
  | "table"
  | "type"
  | "elem"
  | "data"
  | "tag"
  | "field";

export interface Declaration {
  /** With its `$`. */
  name: string;
  kind: Kind;
  /** Where the name stands. */
  start: number;
  end: number;
  /** How it is declared, on one line: a function without its body. */
  signature: string;
  /** The function a parameter, a local or a label belongs to: its number in the text. */
  owner?: number;
  /** Where the block of a label ends: no branch after it can name it. */
  until?: number;
}

const KINDS = new Set<string>([
  "func",
  "param",
  "local",
  "global",
  "memory",
  "table",
  "type",
  "elem",
  "data",
  "tag",
  "field",
]);
const BLOCKS = new Set(["block", "loop", "if", "try_table"]);
/** The parts of a function that say its type. */
const HEADER = new Set(["export", "import", "type", "param", "result"]);

export interface Scan {
  tokens: Token[];
  declarations: Declaration[];
  /** The function an offset is in, by its number in the text. */
  owner(offset: number): number | undefined;
}

export function scan(source: string): Scan {
  const all = tokens(source);
  /** For each `(`, the index of its `)`; of the last token where none closes it. */
  const closing = new Map<number, number>();
  const open: number[] = [];
  all.forEach((token, i) => {
    if (token.type === "open") open.push(i);
    else if (token.type === "close") {
      const start = open.pop();
      if (start !== undefined) closing.set(start, i);
    }
  });
  for (const start of open) closing.set(start, all.length - 1);

  const line = (from: number, to: number) =>
    source
      .slice(all[from]?.start ?? 0, all[to]?.end ?? 0)
      .replace(/;;[^\n]*/g, "")
      .replace(/\s+/g, " ")
      .trim();

  /** `(func $name (param …) (result …))`, from its `(`. */
  const header = (start: number): string => {
    const parts = [line(start, start + 2)];
    let i = start + 3;
    while (all[i]?.type === "open" && HEADER.has(all[i + 1]?.text ?? "")) {
      const end = closing.get(i) ?? i;
      parts.push(line(i, end));
      i = end + 1;
    }
    return `${parts.join(" ")})`;
  };

  const ends = blockEnds(all, closing);
  const functions: { start: number; end: number }[] = [];
  const declarations: Declaration[] = [];
  all.forEach((token, i) => {
    if (token.type !== "word") return;
    const inField = all[i - 1]?.type === "open";
    if (token.text === "func" && inField) {
      const end = all[closing.get(i - 1) ?? i];
      functions.push({ start: token.start, end: end?.end ?? source.length });
    }
    const name = all[i + 1];
    if (name?.type !== "word" || !name.text.startsWith("$")) return;
    const owner = functions.findLastIndex((f) => f.start <= token.start && token.start < f.end);
    const declare = (kind: Kind, signature: string, own: boolean) =>
      declarations.push({
        name: name.text,
        kind,
        start: name.start,
        end: name.end,
        signature: signature.length > 300 ? `${signature.slice(0, 297)}...` : signature,
        ...(own && owner >= 0 ? { owner } : {}),
        ...(kind === "label" ? { until: ends.get(i) ?? source.length } : {}),
      });
    if (BLOCKS.has(token.text)) declare("label", `${token.text} ${name.text}`, true);
    else if (inField && KINDS.has(token.text)) {
      const kind = token.text as Kind;
      // `(type $t)` in a function's header, `(memory $m)` in an instruction use a name.
      const end = closing.get(i - 1) ?? i;
      const uses = end === i + 2 && kind !== "func" && kind !== "tag";
      const inside =
        all[i - 2]?.type === "word" && /^(call|return_call|.*\.)/.test(all[i - 2]?.text ?? "");
      if (uses || inside || (kind === "func" && isExported(all, i))) return;
      const local = kind === "param" || kind === "local";
      declare(kind, kind === "func" ? header(i - 1) : line(i - 1, end), local);
    }
  });
  return {
    tokens: all,
    declarations,
    owner(offset) {
      const index = functions.findLastIndex((f) => f.start <= offset && offset <= f.end);
      return index < 0 ? undefined : index;
    },
  };
}

/**
 * For each block, by its word's index, the offset where it ends: `(block …)`
 * at its `)`, `block … end` at its `end` and the name after that. One that
 * nothing ends has none.
 */
function blockEnds(all: Token[], closing: Map<number, number>): Map<number, number> {
  const ends = new Map<number, number>();
  /** The blocks that wait for an `end`, and in how many brackets each began. */
  const flat: { at: number; depth: number }[] = [];
  let depth = 0;
  all.forEach((token, i) => {
    if (token.type === "open") depth++;
    if (token.type === "close") {
      depth--;
      while ((flat.at(-1)?.depth ?? 0) > depth) ends.set(flat.pop()?.at ?? 0, token.end);
    }
    if (token.type !== "word") return;
    if (BLOCKS.has(token.text)) {
      const close = all[closing.get(i - 1) ?? i];
      if (all[i - 1]?.type !== "open") flat.push({ at: i, depth });
      else if (close?.type === "close") ends.set(i, close.end);
    }
    if (token.text === "end" && flat.at(-1)?.depth === depth) {
      const name = all[i + 1];
      const named = name?.type === "word" && name.text.startsWith("$");
      ends.set(flat.pop()?.at ?? 0, named ? name.end : token.end);
    }
  });
  return ends;
}

/** Whether the `func` at `i` is what an `(export "name" (func $f))` names. */
function isExported(all: Token[], i: number): boolean {
  return all[i - 2]?.type === "string" && all[i - 3]?.text === "export";
}

/** What a name after this word can be; anything where the word does not say. */
function wanted(before: string): Kind[] | undefined {
  if (/^(return_)?call$|^ref\.func$|^start$|^func$/.test(before)) return ["func"];
  if (/^local\./.test(before)) return ["local", "param"];
  if (/^global(\.|$)/.test(before)) return ["global"];
  if (/^br/.test(before)) return ["label"];
  if (/^(struct|array)\.|^type$|^(return_)?call_ref$|^ref/.test(before)) return ["type"];
  if (/^table(\.|$)|call_indirect$/.test(before)) return ["table"];
  if (/^memory(\.|$)|\.(load|store)/.test(before)) return ["memory"];
  if (/^throw$|^catch/.test(before)) return ["tag"];
  return undefined;
}

/** The token at `offset`, or the one that ends there. */
export function tokenAt(all: Token[], offset: number): number {
  const at = all.findIndex((t) => t.start <= offset && offset < t.end);
  if (at >= 0 && all[at]?.type === "word") return at;
  const before = all.findIndex((t) => t.end === offset && t.type === "word");
  return before >= 0 ? before : at;
}

/** The names that can stand at `offset`, the nearest function's own first. */
export function visible(scanned: Scan, offset: number, before: string): Declaration[] {
  const owner = scanned.owner(offset);
  const kinds = wanted(before);
  return scanned.declarations
    .filter((d) => d.owner === undefined || d.owner === owner)
    .filter((d) => d.until === undefined || (d.start <= offset && offset <= d.until))
    .filter((d) => kinds === undefined || kinds.includes(d.kind))
    .sort((a, b) => Number(b.owner !== undefined) - Number(a.owner !== undefined));
}

/** Where the name at `offset` is declared. */
export function declarationAt(scanned: Scan, offset: number): Declaration | undefined {
  const index = tokenAt(scanned.tokens, offset);
  const token = scanned.tokens[index];
  if (token?.type !== "word" || !token.text.startsWith("$")) return undefined;
  const itself = scanned.declarations.find((d) => d.start === token.start);
  if (itself) return itself;
  let before = scanned.tokens[index - 1];
  // `br_table $a $b`: the word before the names.
  for (let i = index - 1; before?.type === "word" && before.text.startsWith("$"); i--)
    before = scanned.tokens[i - 1];
  const candidates = (wide: string) =>
    visible(scanned, offset, wide).filter((d) => d.name === token.text);
  const found = candidates(before?.type === "word" ? before.text : "");
  const all = found.length > 0 ? found : candidates("");
  // A label is the innermost one: the last declared before the branch.
  return all.findLast((d) => d.kind === "label" && d.start < offset) ?? all[0];
}
