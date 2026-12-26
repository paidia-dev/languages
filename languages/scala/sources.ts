/**
 * What both workers of the Scala package give the compiler and take from it: the document as
 * `Main.scala`, the site's own code beside it, and the compiler's diagnostics as LSP's.
 */
import type { Diagnostic } from "@paidia/worker";
import type { Visible } from "../class-names.ts";
import type { ForkDiagnostic, SourceFile } from "./compiler.ts";

/** The document's file name, as diagnostics name it. */
export const MAIN = "Main.scala";

/** The site's own code, then the document, as files. */
export const sources = (text: string, own: readonly SourceFile[] = []): SourceFile[] => [
  ...own,
  { path: MAIN, content: text },
];

/** What a program sees of the class library without an import. */
export const VISIBLE: Visible = {
  noCode:
    /\/\/.*|\/\*[\s\S]*?(?:\*\/|$)|"""[\s\S]*?"""+|"(?:\\.|[^"\\\n])*"|'(?:\\.[^'\n]*|[^'\\\n])'/g,
  packages: () => ["scala", "java.lang"],
  nested: true,
  importing: (name) => `import ${name}`,
};

/** A fork diagnostic as LSP's; positions from 0 in both. */
export function toLsp(d: ForkDiagnostic): Diagnostic {
  const line = d.line ?? 0;
  const character = d.column ?? 0;
  const end = {
    line: d.endLine ?? line,
    character: d.endColumn ?? (d.endLine === null ? character : 0),
  };
  return {
    range: { start: { line, character }, end },
    severity: d.severity === "error" ? 1 : 2,
    source: "scala",
    message: d.message,
    ...(d.code ? { code: d.code } : {}),
  };
}

/**
 * The diagnostics of the document; one in another file, or of none, is placed at the document's
 * start with its file and line named. A warning in the site's own code, by the files in `own`, is
 * for the site's author, who saw it when the package was built.
 */
export function documentDiagnostics(
  diagnostics: readonly ForkDiagnostic[],
  own: readonly SourceFile[] = [],
): Diagnostic[] {
  const shown = diagnostics.filter(
    (d) => d.severity === "error" || !own.some(({ path }) => path === d.file),
  );
  return shown.map((d) => {
    if (d.file === MAIN) return toLsp(d);
    const where = d.file === null ? "" : `${d.file}:${(d.line ?? 0) + 1}: `;
    return { ...toLsp(d), range: ORIGIN_RANGE, message: `${where}${d.message}` };
  });
}

const ORIGIN_RANGE = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

/** The range of the text on `line` (from 0), without its indentation. */
export function lineRange(text: string, line: number): Diagnostic["range"] {
  const content = text.split(/\r\n|\n/)[line] ?? "";
  const start = content.length - content.trimStart().length;
  return {
    start: { line, character: start },
    end: { line, character: Math.max(start, content.trimEnd().length) },
  };
}

/** An uncaught exception's text: a stack that ran over is the browser's own error, and Java's here. */
export function thrownText(said: string): string {
  return /^RangeError: Maximum call stack|^InternalError: too much recursion/.test(said)
    ? "java.lang.StackOverflowError"
    : said;
}

/** How the linker writes a class, or a method by its class, its name and its types. */
const NAMED = /(?:(?:static|private|constructor) )*([\w.$]+?)(\.<init>)?(\(.*)?$/.source;
const MISSING = new RegExp(`^Referring to non-existent (?:class|method|field) ${NAMED}`);
/** What needs the missing part, from it to the program's start, a line for each. */
const NEEDED_BY = new RegExp(`^\\s+(?:called|dispatched) from ${NAMED}`);
/** What is not the reader's. */
const LIBRARY = /^(?:javax?|scala)\./;

/** Scala's name of an object or an inner class. */
const plain = (name: string) => name.replace(/\$(?=\.|$)/g, "").replaceAll("$", ".");

/** Where the program names a class or a member, `pkg.Class.member`, or makes an object of the class. */
function rangeOfName(text: string, name: string, isNew: boolean): Diagnostic["range"] | undefined {
  const [simple = "", owner] = name.split(".").reverse();
  const places = [...text.matchAll(new RegExp(`(?:(\\w+)\\s*\\.\\s*)?\\b(${simple})\\b`, "dg"))];
  const at =
    (isNew ? places.find(({ index }) => /\bnew\s+$/.test(text.slice(0, index))) : undefined) ??
    // Not the member of another class: `String.join` for a thread's.
    places.find(([, before = ""]) => !/^[A-Z]/.test(before) || before === owner);
  const [from, to] = at?.indices?.[2] ?? [];
  if (from === undefined || to === undefined) return undefined;
  const before = text.slice(0, from).split("\n");
  const start = { line: before.length - 1, character: before.at(-1)?.length ?? 0 };
  return { start, end: { ...start, character: start.character + to - from } };
}

/**
 * What the linker says of a program that compiles: which part of Java's library is not here, at the
 * first place where the program names it, or names what needs it; or that there is no entry point.
 */
export function unlinked(errors: readonly string[], text: string): Diagnostic[] {
  const found = new Map<string, { name: string; isNew: boolean; by?: string | undefined }>();
  for (const [index, error] of errors.entries()) {
    const [, called = "", init, method] = MISSING.exec(error) ?? [];
    if (method && called.endsWith(".main") && !/^javax?\./.test(called))
      return [
        {
          range: ORIGIN_RANGE,
          severity: 1,
          source: "scala",
          message: `${called.slice(0, -".main".length)} has no \`main(args: Array[String])\` to start: add one, or a \`@main\` method.`,
        },
      ];
    const name = plain(called);
    const key = init ? `new ${name}` : name;
    if (name === "" || found.has(key)) continue;
    // The last of the library's before the reader's code, which calls it.
    let by: string | undefined;
    for (const line of errors.slice(index + 1)) {
      const needs = NEEDED_BY.exec(line)?.[1];
      if (needs === undefined || !LIBRARY.test(needs)) break;
      if (plain(needs) !== name) by = plain(needs);
    }
    found.set(key, { name, isNew: init !== undefined, by });
  }
  if (found.size === 0)
    return [
      { range: ORIGIN_RANGE, severity: 1, source: "scala", message: errors.join("\n").trim() },
    ];
  // Of a class that is missing, not its constructors and methods too.
  const all = [...found.values()].filter(
    ({ name, isNew }) =>
      !(isNew && found.has(name)) &&
      ![...found.keys()].some((other) => name.startsWith(`${other}.`)),
  );
  const said = all.map(({ name, isNew, by }) => {
    const part = /^javax?\./.test(name)
      ? ": of Java's library it has the part that Scala.js has"
      : "";
    return {
      range: rangeOfName(text, by ?? name, isNew && by === undefined) ?? ORIGIN_RANGE,
      severity: 1 as const,
      source: "scala",
      message: `This playground does not have ${isNew ? "this constructor of " : ""}${name}${by ? `, which ${by} needs` : ""}${part}.`,
    };
  });
  // In the order of the program, not of the linker's search.
  return said.sort(
    ({ range: { start: a } }, { range: { start: b } }) =>
      a.line - b.line || a.character - b.character,
  );
}
