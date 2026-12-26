/**
 * Reads the names an R text declares, for hover, completion and go to definition: also in a text that is
 * being typed and that R's parser does not take. R itself says the rest (editor.R).
 */

export interface Token {
  kind: "name" | "string" | "number" | "operator" | "newline";
  /** As written; a quoted name without its backticks. */
  text: string;
  start: number;
  end: number;
}

const NAME = /[\p{L}\p{Nl}.][\p{L}\p{Nl}\p{Mn}\p{Mc}\p{Nd}\p{Pc}.]*/uy;
const NUMBER = /(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)[Li]?/y;
const RAW = /[rR](["'])(-*)([([{])/y;
const OPERATOR =
  /%[^%\n]*%|<<-|->>|\|>|:::|::|:=|<-|->|<=|>=|==|!=|&&|\|\||\[\[|\\|[-+*/^=<>!&|~?:$@()[\]{},;]/y;

/** The tokens of a text, comments and spaces left out. */
export function tokens(text: string): Token[] {
  const found: Token[] = [];
  let at = 0;
  const match = (pattern: RegExp) => {
    pattern.lastIndex = at;
    return pattern.exec(text);
  };
  while (at < text.length) {
    const start = at;
    const c = text[at] as string;
    const add = (kind: Token["kind"], end: number, own = text.slice(start, end)) => {
      found.push({ kind, text: own, start, end });
      at = end;
    };
    const raw = match(RAW);
    if (raw) {
      const [, quote, dashes, open] = raw as unknown as [string, string, string, "(" | "[" | "{"];
      const close = `${{ "(": ")", "[": "]", "{": "}" }[open]}${dashes}${quote}`;
      const end = text.indexOf(close, RAW.lastIndex);
      add("string", end < 0 ? text.length : end + close.length);
    } else if (c === "#") {
      const end = text.indexOf("\n", at);
      at = end < 0 ? text.length : end;
    } else if (c === '"' || c === "'" || c === "`") {
      let end = at + 1;
      while (end < text.length && text[end] !== c) end += text[end] === "\\" ? 2 : 1;
      end = Math.min(end + 1, text.length);
      if (c === "`") add("name", end, text.slice(start + 1, end - 1));
      else add("string", end);
    } else if (c === "\n") add("newline", at + 1);
    else {
      const number = match(NUMBER);
      const name = number ? null : match(NAME);
      const operator = number || name ? null : match(OPERATOR);
      if (number) add("number", NUMBER.lastIndex);
      else if (name) add("name", NAME.lastIndex);
      else if (operator) add("operator", OPERATOR.lastIndex);
      else at++;
    }
  }
  return found;
}

export interface Declaration {
  name: string;
  kind: "variable" | "function" | "argument";
  /** Where its name is written. */
  start: number;
  end: number;
  /** A function's arguments, as written. */
  parameters?: string[];
  /** The names of what it holds, where the text gives them: `data.frame(a = 1, b = 2)`. */
  members?: string[];
}

export interface Scan {
  tokens: Token[];
  declarations: Declaration[];
  /** The packages that the text loads or names (`library(x)`, `x::f`). */
  packages: string[];
}

const OPEN = new Set(["(", "[", "[[", "{"]);
const CLOSE = new Set([")", "]", "}"]);
const HOLDERS = new Set(["data.frame", "list", "c", "tibble", "data_frame", "cbind", "data.table"]);
const LOADERS = new Set(["library", "require", "requireNamespace", "loadNamespace"]);
const ASSIGN = new Set(["<-", "<<-", "=", ":="]);

export function scan(text: string): Scan {
  const all = tokens(text).filter((t) => t.kind !== "newline");
  const declarations: Declaration[] = [];
  const packages = new Set<string>();
  /** The arguments of the parentheses that open at `open`: where each begins and ends. */
  const argumentsAt = (open: number): [from: number, to: number][] => {
    const found: [number, number][] = [];
    let depth = 0;
    let from = open + 1;
    for (let i = open; i < all.length; i++) {
      const { kind, text: t } = all[i] as Token;
      if (kind !== "operator") continue;
      if (OPEN.has(t)) depth += t === "[[" ? 2 : 1;
      else if (CLOSE.has(t)) {
        if (--depth === 0) {
          if (i > from) found.push([from, i]);
          return found;
        }
      } else if (t === "," && depth === 1) {
        found.push([from, i]);
        from = i + 1;
      }
    }
    if (all.length > from) found.push([from, all.length]);
    return found;
  };
  const written = (from: number, to: number) =>
    text.slice((all[from] as Token).start, (all[to - 1] as Token).end).replace(/\s+/g, " ");
  const is = (i: number, ...texts: string[]) =>
    all[i]?.kind === "operator" && texts.includes((all[i] as Token).text);
  /** Whether an anonymous function begins at `i`: where its parentheses are. */
  const functionAt = (i: number) =>
    ((all[i]?.kind === "name" && all[i]?.text === "function") || is(i, "\\")) && is(i + 1, "(")
      ? i + 1
      : undefined;

  /** Inside how many parentheses and brackets a token is; a brace begins anew. */
  const depths: number[] = [];
  const stack: number[] = [];
  let depth = 0;
  for (const token of all) {
    if (token.kind === "operator" && CLOSE.has(token.text))
      depth = token.text === "}" ? (stack.pop() ?? 0) : Math.max(depth - 1, 0);
    depths.push(depth);
    if (token.kind !== "operator") continue;
    if (token.text === "{") {
      stack.push(depth);
      depth = 0;
    } else if (OPEN.has(token.text)) depth += token.text === "[[" ? 2 : 1;
  }

  const declare = (token: Token, value: number | undefined): void => {
    const own = { name: token.text, start: token.start, end: token.end };
    const open = value === undefined ? undefined : functionAt(value);
    if (open !== undefined) {
      const parameters = argumentsAt(open).map(([from, to]) => written(from, to));
      declarations.push({ ...own, kind: "function", parameters });
      return;
    }
    const holder = value === undefined ? undefined : all[value];
    const members =
      holder?.kind === "name" && HOLDERS.has(holder.text) && is((value as number) + 1, "(")
        ? argumentsAt((value as number) + 1).flatMap(([from, to]) =>
            to > from + 1 && is(from + 1, "=")
              ? [(all[from] as Token).text.replace(/^["']|["']$/g, "")]
              : [],
          )
        : [];
    declarations.push({ ...own, kind: "variable", ...(members.length > 0 ? { members } : {}) });
  };

  for (const [i, token] of all.entries()) {
    const next = all[i + 1];
    const open = functionAt(i);
    if (open !== undefined)
      for (const [from] of argumentsAt(open)) {
        const { kind, text: name, start, end } = all[from] as Token;
        if (kind === "name" && name !== "...")
          declarations.push({ name, kind: "argument", start, end });
      }
    if (is(i, "->", "->>") && next?.kind === "name") declare(next, undefined);
    if (token.kind !== "name") continue;
    if (is(i + 1, "::", ":::")) packages.add(token.text);
    if (token.text === "for" && is(i + 1, "(") && all[i + 2]?.kind === "name")
      declare(all[i + 2] as Token, undefined);
    if (LOADERS.has(token.text) && is(i + 1, "(")) {
      const name = all[i + 2];
      if (name?.kind === "name") packages.add(name.text);
      else if (name?.kind === "string") packages.add(name.text.slice(1, -1));
    }
    if (is(i - 1, "$", "@", "::", ":::")) {
      // `x$new <- …' adds to what `x' holds.
      const owner = all[i - 2];
      const holder = declarations.findLast((d) => d.name === owner?.text);
      if (is(i - 1, "$") && is(i + 1, "<-", "=") && holder)
        holder.members = [...new Set([...(holder.members ?? []), token.text])];
      continue;
    }
    // Within a call `=' names an argument.
    if (next && ASSIGN.has(next.text) && is(i + 1, next.text))
      if (next.text !== "=" || depths[i] === 0) declare(token, i + 2);
  }
  return { tokens: all, declarations, packages: [...packages] };
}

/** The two functions that run another file's code where they stand. */
const SOURCES = new Set(["source", "sys.source"]);

/**
 * The texts of the files that a text runs by `source()`, and that these run in their turn. Where the
 * file is not simply written (`source(path)`, `lapply(paths, source)`), any may be meant.
 */
export function sourced(text: string, files: readonly { name: string; text: string }[]): string[] {
  const taken = new Set<(typeof files)[number]>();
  const take = (from: string) => {
    const all = tokens(from).filter((t) => t.kind !== "newline");
    for (const [i, { kind, text: name }] of all.entries()) {
      if (kind !== "name" || !SOURCES.has(name)) continue;
      const [open, file, end] = all.slice(i + 1, i + 4);
      const path =
        open?.text === "(" && (end?.text === ")" || end?.text === ",") && file?.kind === "string"
          ? /^["'](?:\.\/)*([^\\]*)["']$/.exec(file.text)?.[1]
          : undefined;
      for (const f of files)
        if ((path === undefined || f.name === path) && !taken.has(f)) {
          taken.add(f);
          take(f.text);
        }
    }
  };
  take(text);
  return [...taken].map((f) => f.text);
}

/** The names that a text uses other than to call them: each may be one that it defines. */
export function mentioned(text: string): string[] {
  const all = tokens(text).filter((t) => t.kind !== "newline");
  const names = all.flatMap(({ kind, text: name }, i) => {
    if (all[i + 1]?.text === "(") return [];
    if (kind === "string") return [name.slice(1, -1)];
    return kind === "name" ? [name] : [];
  });
  return [...new Set(names)].filter((name) => !name.includes("\n"));
}

/** The declaration of `name` that a use at `offset` most likely means: the last one before it, else the first. */
export function declarationOf(
  declarations: Declaration[],
  name: string,
  offset: number,
): Declaration | undefined {
  const own = declarations.filter((d) => d.name === name);
  return own.findLast((d) => d.start <= offset) ?? own[0];
}

/** The call around `offset`: the function's name and which of its arguments the cursor is in, from 0. */
export function callAt(
  text: string,
  offset: number,
): { name: string; argument: number; named?: string } | undefined {
  const before = tokens(text.slice(0, offset)).filter((t) => t.kind !== "newline");
  let depth = 0;
  let argument = 0;
  let from = before.length;
  for (let i = before.length - 1; i >= 0; i--) {
    const token = before[i] as Token;
    if (token.kind !== "operator") continue;
    if (CLOSE.has(token.text)) depth++;
    else if (OPEN.has(token.text)) {
      if (depth > 0) {
        depth -= token.text === "[[" ? 2 : 1;
        continue;
      }
      if (argument === 0) from = i + 1;
      const called = before[i - 1];
      if (token.text !== "(" || called?.kind !== "name") return undefined;
      const isPath = before[i - 2]?.text === "::" && before[i - 3]?.kind === "name";
      const first = before[from];
      const named =
        first?.kind === "name" && before[from + 1]?.text === "=" ? first.text : undefined;
      return {
        name: isPath ? `${before[i - 3]?.text}::${called.text}` : called.text,
        argument,
        ...(named === undefined ? {} : { named }),
      };
    } else if (token.text === "," && depth === 0) {
      if (argument === 0) from = i + 1;
      argument++;
    }
  }
  return undefined;
}
