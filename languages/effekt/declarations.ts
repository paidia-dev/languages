/**
 * Completion for Effekt, read from source. The compiler's JavaScript build
 * exports no completion and keeps no scopes (Scala.js drops what is not
 * exported), so the language server offers what the text itself declares:
 * keywords; the names the document declares; the top-level declarations,
 * interface operations and constructors of the modules it imports and of the
 * prelude, each with its signature and doc comment; after `import`, module
 * paths. It knows neither local scopes nor types: after a dot it offers every
 * function. Pure, so that the unit tests need no compiler.
 */
import { offsetAt } from "@paidia/protocol";

/** LSP's CompletionItemKind, the part used. */
export const Kind = {
  Method: 2,
  Function: 3,
  Constructor: 4,
  Variable: 6,
  Class: 7,
  Interface: 8,
  Module: 9,
  Keyword: 14,
  Constant: 21,
  Struct: 22,
} as const;

/** The modules every program imports without saying so. */
export const PRELUDE = [
  "effekt",
  "option",
  "partial",
  "stream",
  "control",
  "list",
  "result",
  "exception",
  "array",
  "char",
  "bytearray",
  "stringbuffer",
  "string",
  "ref",
];

export const KEYWORDS = [
  "let",
  "true",
  "false",
  "val",
  "var",
  "if",
  "else",
  "while",
  "type",
  "effect",
  "interface",
  "try",
  "with",
  "case",
  "do",
  "match",
  "def",
  "module",
  "import",
  "export",
  "extern",
  "include",
  "record",
  "box",
  "unbox",
  "return",
  "region",
  "resource",
  "new",
  "and",
  "is",
  "namespace",
  "private",
  "resume",
  "in",
  "at",
];

export interface Declaration {
  name: string;
  kind: number;
  /** The declaration up to its body, on one line. */
  signature: string;
  /** Its `///` comment. */
  doc: string;
  /** The module it comes from, or null for the document's own. */
  module: string | null;
  /** From 0, in its module's source. */
  line: number;
}

export interface Position {
  line: number;
  character: number;
}

const DECLARATION =
  /^(extern\s+(?:\{[^}]*\}\s*|\w+\s+)*?)?(def|val|var|type|record|interface|effect|resource)\s+([A-Za-z_][A-Za-z0-9_]*)(?!\w|::)/;

const KINDS: Record<string, number> = {
  def: Kind.Function,
  val: Kind.Constant,
  var: Kind.Variable,
  type: Kind.Class,
  record: Kind.Struct,
  interface: Kind.Interface,
  effect: Kind.Interface,
  resource: Kind.Variable,
};

/** The code of a line without its string literals and line comment, to count braces in. */
const code = (line: string) =>
  line.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""').replace(/\/\/.*$/, "");

const count = (text: string, char: string) => text.split(char).length - 1;

/** A declaration's signature: its lines up to the body, as one line. */
function signature(lines: string[], i: number): string {
  let text = (lines[i] ?? "").trim();
  let depth = count(code(text), "(") - count(code(text), ")");
  for (let j = i + 1; depth > 0 && j < lines.length && j < i + 8; j++) {
    const next = (lines[j] ?? "").trim();
    text += ` ${next}`;
    depth += count(code(next), "(") - count(code(next), ")");
  }
  return text
    .replace(/\s=(?![=>])[\s\S]*$/, "")
    .replace(/\s*\{\s*$/, "")
    .replace(/;\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The declarations a module's source makes visible to an importer: its
 * top-level ones, the operations of its interfaces and the constructors of
 * its types.
 */
export function declarations(text: string, module: string | null): Declaration[] {
  const lines = text.split("\n");
  const found: Declaration[] = [];
  let documentation: string[] = [];
  let depth = 0;
  let container: string | null = null;
  let multiline = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (multiline) {
      if (count(line, '"""') % 2 === 1) multiline = false;
      continue;
    }
    if (count(line, '"""') % 2 === 1) {
      multiline = true;
      documentation = [];
      continue;
    }
    if (trimmed.startsWith("///")) {
      documentation.push(trimmed.replace(/^\/\/\/ ?/, ""));
      continue;
    }
    const comment = documentation.join("\n").trim();
    documentation = [];
    const add = (name: string, kind: number) =>
      found.push({ name, kind, signature: signature(lines, i), doc: comment, module, line: i });
    if (depth === 0) {
      const match = DECLARATION.exec(trimmed);
      if (match) {
        const keyword = match[2] ?? "";
        add(match[3] ?? "", KINDS[keyword] ?? Kind.Function);
        container = keyword === "type" || keyword === "interface" ? keyword : null;
      }
    } else if (depth === 1 && container === "interface") {
      const match = /^def\s+(\w+)/.exec(trimmed);
      if (match) add(match[1] ?? "", Kind.Method);
    } else if (depth === 1 && container === "type") {
      const match = /^([A-Z]\w*)\s*(\(|;|$)/.exec(trimmed);
      if (match) add(match[1] ?? "", Kind.Constructor);
    }
    const c = code(line);
    depth = Math.max(0, depth + count(c, "{") - count(c, "}"));
    if (depth === 0) container = null;
  }
  return found;
}

/** The constructors of the type, or the operations of the interface, that line `i` declares. */
function members(lines: string[], i: number, keyword: string): Declaration[] {
  const found: Declaration[] = [];
  let braces = 0;
  let brackets = 0;
  for (let line = i; line < lines.length; line++) {
    for (const { 0: token } of code(lines[line] ?? "").matchAll(
      /[{}()[\]]|\bdef\s+\w+[^;}]*|\w+(?:\s*\([^)]*\))?/g,
    )) {
      if (token === "{") braces++;
      else if (token === "}") {
        if (--braces === 0) return found;
      } else if (/^[([]$/.test(token)) brackets++;
      else if (/^[)\]]$/.test(token)) brackets--;
      else if (braces === 1 && brackets === 0) {
        const name = (keyword === "type" ? /^([A-Z]\w*)/ : /^def\s+(\w+)/).exec(token)?.[1];
        const kind = keyword === "type" ? Kind.Constructor : Kind.Method;
        const signature = token.replace(/\s+/g, " ").trim();
        if (name) found.push({ name, kind, signature, doc: "", module: null, line });
      }
    }
    // Without a body.
    if (braces === 0) return found;
  }
  return found;
}

/** The declarations of the document itself, at any depth. */
export function ownDeclarations(text: string): Declaration[] {
  const lines = text.split("\n");
  const found: Declaration[] = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? "").trim().replace(/^private\s+/, "");
    const match = DECLARATION.exec(trimmed);
    if (!match) continue;
    const [, , keyword = "", name = ""] = match;
    found.push({
      name,
      kind: KINDS[keyword] ?? Kind.Function,
      signature: signature(lines, i),
      doc: "",
      module: null,
      line: i,
    });
    if (keyword === "type") found.push(...members(lines, i, keyword));
    // An operation on a line of its own is found there.
    if (keyword === "interface")
      found.push(...members(lines, i, keyword).filter(({ line }) => line === i));
  }
  return found;
}

/**
 * The declarations of the document that a use of `name` may mean; none if several have it and one of them
 * is a `val` or a `var`: which one is in scope is not known here.
 */
export function definitionsOf(text: string, name: string): Declaration[] {
  const found = ownDeclarations(text).filter((d) => d.name === name);
  const isValue = ({ kind }: Declaration) => kind === Kind.Constant || kind === Kind.Variable;
  return found.length > 1 && found.some(isValue) ? [] : found;
}

/** The modules a document imports. */
export const imports = (text: string): string[] =>
  Array.from(text.matchAll(/^\s*import\s+([\w/]+)/gm), (m) => m[1] ?? "");

/** The identifier at a position, and its range. */
export function wordAt(text: string, position: Position) {
  const lineStart = offsetAt(text, { line: position.line, character: 0 });
  const lineEnd = text.indexOf("\n", lineStart);
  const line = text.slice(lineStart, lineEnd < 0 ? text.length : lineEnd);
  for (const match of line.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
    const start = match.index;
    const end = start + match[0].length;
    if (start <= position.character && position.character <= end)
      return {
        word: match[0],
        range: {
          start: { line: position.line, character: start },
          end: { line: position.line, character: end },
        },
      };
  }
  return null;
}

/** A declaration as markdown: its signature, its comment, its module. */
export function markdown(declaration: Declaration, overloads = 0): string {
  const parts = [`\`\`\`effekt\n${declaration.signature}\n\`\`\``];
  if (overloads > 0) parts.push(`and ${overloads} more overload${overloads > 1 ? "s" : ""}`);
  if (declaration.doc) parts.push(declaration.doc);
  if (declaration.module) parts.push(`from \`${declaration.module}\``);
  return parts.join("\n\n");
}

export interface Completion {
  label: string;
  kind: number;
  detail?: string;
  documentation?: { kind: "markdown"; value: string };
  textEdit: { range: { start: Position; end: Position }; newText: string };
}

/**
 * What to offer at `position`. `visible` is every declaration the document may
 * name (its own, its imports' and the prelude's), `paths` the module paths
 * `import` may name.
 */
export function complete(
  text: string,
  position: Position,
  visible: Declaration[],
  paths: string[],
): Completion[] {
  const lineStart = offsetAt(text, { line: position.line, character: 0 });
  const before = text.slice(lineStart, offsetAt(text, position));

  const importing = /^\s*import\s+([\w/]*)$/.exec(before);
  if (importing) {
    const partial = importing[1] ?? "";
    const range = {
      start: { line: position.line, character: position.character - partial.length },
      end: position,
    };
    return paths
      .filter((path) => path.startsWith(partial))
      .map((path) => ({
        label: path,
        kind: Kind.Module,
        detail: "module",
        textEdit: { range, newText: path },
      }));
  }

  const prefix = /[A-Za-z_][A-Za-z0-9_]*$/.exec(before)?.[0] ?? "";
  const afterDot = before.slice(0, before.length - prefix.length).endsWith(".");
  const lower = prefix.toLowerCase();
  const range = {
    start: { line: position.line, character: position.character - prefix.length },
    end: position,
  };

  const groups = new Map<string, { declaration: Declaration; overloads: number }>();
  for (const declaration of visible) {
    if (!declaration.name.toLowerCase().startsWith(lower)) continue;
    if (afterDot && declaration.kind !== Kind.Function) continue;
    const key = `${declaration.name} ${declaration.kind}`;
    const group = groups.get(key);
    if (group) group.overloads++;
    else groups.set(key, { declaration, overloads: 0 });
  }
  const items: Completion[] = Array.from(groups.values(), ({ declaration, overloads }) => ({
    label: declaration.name,
    kind: declaration.kind,
    detail: declaration.signature,
    documentation: { kind: "markdown", value: markdown(declaration, overloads) },
    textEdit: { range, newText: declaration.name },
  }));
  if (!afterDot)
    for (const keyword of KEYWORDS)
      if (keyword.startsWith(lower))
        items.push({ label: keyword, kind: Kind.Keyword, textEdit: { range, newText: keyword } });
  return items;
}
