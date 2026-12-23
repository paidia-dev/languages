/**
 * What the compiler, the linker and a stopped program write, as diagnostics of the document. The
 * compiler writes `main.go:9:2: declared and not used: x`, its column in bytes, and may go on in
 * lines that start with a tab.
 */
import type { Item } from "@paidia/protocol";
import type { Diagnostic } from "@paidia/worker";
import { fileHead, isInternal, lineOf } from "./imports.ts";
import { notThere } from "./library.ts";

export type { Diagnostic };

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

/** Diagnostics as an item of an output. */
export const listed = (data: Diagnostic[]): Item => ({ kind: DIAGNOSTICS, data });

/** The document's file name, as every message names it. */
export const MAIN = "main.go";
/** The file name of a hidden setup and prelude before the reader's code. */
export const HIDDEN = "setup.go";

export interface Source {
  /** The document, whole. */
  text: string;
  /** The line, from 0, where the reader's code starts. */
  firstLine: number;
  /** The site's own libraries, for the message about an import that is not there. */
  there?: string;
}

/**
 * The document as the compiler gets it. With hidden lines before the reader's code, two line
 * directives make every message, a panic's trace included, count from the code's own first line.
 * They name a column too: without one the compiler gives none for the lines after them.
 */
export function compiled({ text, firstLine }: Source): string {
  if (firstLine === 0) return text;
  const lines = text.split("\n");
  return [
    `//line ${HIDDEN}:1:1`,
    ...lines.slice(0, firstLine),
    `//line ${MAIN}:1:1`,
    ...lines.slice(firstLine),
  ].join("\n");
}

const encoder = new TextEncoder();

/** The UTF-16 offset in `line` of a column in bytes, from 1. */
function character(line: string, column: number): number {
  let bytes = 1;
  let at = 0;
  for (const point of line) {
    if (bytes >= column) break;
    bytes += encoder.encode(point).length;
    at += point.length;
  }
  return at;
}

/** The end of what starts at `at`: a word, a text, or one character. */
function end(line: string, at: number): number {
  const rest = line.slice(at);
  const token = /^(?:[\p{L}\p{Nd}_]+|"(?:[^"\\]|\\.)*"|`[^`]*`|'(?:[^'\\]|\\.)*'|\S)/u.exec(rest);
  return at + (token?.[0].length ?? 0);
}

/**
 * What a message of the compiler means here: for an import the library does not have, the `go`
 * command's words (the compiler's name a file); for an embedded file, that there is none.
 */
function reworded(message: string, there: string): string {
  if (message.endsWith("build system did not supply embed configuration"))
    return "go:embed: there are no files to embed here";
  const missing = /^could not import (\S+) \(/.exec(message)?.[1];
  if (missing === undefined) return message;
  if (isInternal(missing)) return `use of internal package ${missing} not allowed`;
  if (missing === "C") return "cgo is not available here";
  return notThere(missing, there);
}

/**
 * A line that goes on from the one before, without its indent. Where it names a second place after
 * a line directive (`compiled`), the real one follows in brackets, `main.go:1:6[./main.go:8:6]`,
 * and a place in the hidden code is no line of the reader's.
 */
const continued = (line: string): string =>
  line
    .trim()
    .replace(/^(\w+\.go)(:\d+(?::\d+)?)\[[^\]]*\]: (.*)$/, (_, file, place, said) =>
      file === HIDDEN ? `${said}, in the page's hidden code` : `${file}${place}: ${said}`,
    );

/** What the compiler says of the file `name`: `line 3: undefined: x`, a line each. */
export function said(output: string, name: string, there = ""): string {
  const found: string[] = [];
  for (const line of output.split("\n")) {
    const [, file, row, message = ""] =
      /^(?:\.\/)?(\w+\.go):(\d+)(?::\d+)?: (.*)$/.exec(line) ?? [];
    if (file === name && message !== "too many errors")
      found.push(`line ${row}: ${reworded(message, there)}`);
    else if (line.startsWith("\t") && found.length > 0) found.push(line.trim());
  }
  return found.join("\n");
}

/** The places of the document a tool's output names, with their messages. */
export function diagnostics(output: string, { text, firstLine, there = "" }: Source): Diagnostic[] {
  const lines = text.split("\n");
  const found: Diagnostic[] = [];
  for (const line of output.split("\n")) {
    const last = found.at(-1);
    if (line.startsWith("\t")) {
      if (last) last.message += `\n${continued(line)}`;
      continue;
    }
    const place = /^(?:\.\/)?(\w+\.go):(\d+)(?::(\d+))?: (.*)$/.exec(line);
    if (!place) continue;
    const [, file, row = "", column = "1", message = ""] = place;
    // Not the file ./toolchain.ts adds, nor the compiler's own end of the list, at the error it
    // did not write.
    if ((file !== MAIN && file !== HIDDEN) || message === "too many errors") continue;
    const at = Number(row) - 1 + (file === MAIN ? firstLine : 0);
    const content = lines[at] ?? "";
    const start = character(content, Number(column));
    found.push({
      range: {
        start: { line: at, character: start },
        end: { line: at, character: end(content, start) },
      },
      severity: 1,
      source: "go",
      message: reworded(message, there),
    });
  }
  return found;
}

/**
 * Why a tool failed: the places it names, or else its words, at the reader's first line: another
 * package than `main`, no function `main`, or a fault of the tool.
 */
export function failure(output: string, source: Source): Diagnostic[] {
  const found = diagnostics(output, source);
  if (found.length > 0) return found;
  const { name, at } = fileHead(source.text);
  if (output.trimEnd().endsWith("not package main")) {
    const range = { start: lineOf(source.text, at), end: lineOf(source.text, at + name.length) };
    return [{ range, severity: 1, source: "go", message: `package ${name} is not a main package` }];
  }
  const missing = "function main is undeclared in the main package";
  const message = output.includes(missing) ? missing : output.trim();
  const first = { line: source.firstLine, character: 0 };
  return [{ range: { start: first, end: first }, severity: 1, source: "go", message }];
}

/**
 * What the compiler decided of the reader's code, from its output with `-m`: which calls it copied
 * in, and which values go to the heap. Each decision once, in the order of the code.
 */
export function decisions(output: string, source: Source): Diagnostic[] {
  const found = new Map<string, Diagnostic>();
  for (const decision of diagnostics(output, source)) {
    const { start } = decision.range;
    if (start.line < source.firstLine) continue;
    const key = `${start.line}:${start.character}:${decision.message}`;
    if (!found.has(key)) found.set(key, { ...decision, severity: 3 });
  }
  return [...found.values()].sort(
    (a, b) =>
      a.range.start.line - b.range.start.line || a.range.start.character - b.range.start.character,
  );
}

/** A line of the reader's code in a trace. */
const READER = /^\t(?:\.\/)?main\.go:(\d+)/m;
/** A goroutine of a trace that waits for what only the world outside the program can send. */
const OUTSIDE: [waits: RegExp, thing: string][] = [
  [/^net\.\(\*(?:fakeNetFD\)\.accept|packetQueue\)\.recvfrom)\(/m, "connection"],
  [/^os\/signal\.signal_recv\(/m, "signal"],
];
/** The port's own goroutine, which takes the browser's events. */
const EVENTS = /^goroutine \d+ \[.*\]:\nsyscall\/js\.handleEvent\(/;

/**
 * What to say of a program whose goroutines wait for ever, from the runtime's words and trace
 * (./process.ts). A server, or a program that waits for a signal, has done nothing wrong: elsewhere
 * it would go on. What `main` waits for may be something else, so then its place is told. Else it
 * is the deadlock the runtime says, in the words it has on a computer.
 */
export function asleep(trace: string): { deadlock: boolean; text: string } {
  const [said = "", ...goroutines] = trace.trimEnd().split("\n\n");
  const thing = OUTSIDE.find(([waits]) => waits.test(trace))?.[1];
  if (thing !== undefined) {
    const first = goroutines.find((goroutine) => goroutine.startsWith("goroutine 1 ["));
    const line = OUTSIDE.some(([waits]) => waits.test(first ?? ""))
      ? undefined
      : READER.exec(first ?? "")?.[1];
    const place = line === undefined ? "" : ` \`main\` waits at line ${line}.`;
    return {
      deadlock: false,
      text: `The program waits for a ${thing}, and none can come from outside: it ends here.${place}\n`,
    };
  }
  const own = goroutines.filter((goroutine) => !EVENTS.test(goroutine));
  const words =
    own.length > 0
      ? said
      : said.replace("all goroutines are asleep", "no goroutines (main called runtime.Goexit)");
  return { deadlock: true, text: `${[words, ...own].join("\n\n")}\n` };
}

/** What `net` says when a program looks for an address outside it: a name, or a number. */
const ADDRESS =
  /\blookup \S+ on \S+:53\b|\bdial (?:tcp|udp)[46]? (?!127\.|\[::1?\]|0\.0\.0\.0|:)[\d[]/;

/** Whether a program's output has such an error. */
export const seeksNetwork = (text: string): boolean => ADDRESS.test(text);

/**
 * The words of a panic or a fatal error, the last ones: the program may have printed such a line
 * itself. `testing` panics again with what a test panicked with.
 */
const panicked = (stderr: string) =>
  [...stderr.matchAll(/^((?:panic|fatal error): .*?)(?: \[recovered[^\]]*\])?$/gm)].at(-1);

/** What a program that stopped itself said of it. */
export const lastWords = (stderr: string): string | undefined => panicked(stderr)?.[1];

/** Where a program stopped itself, if its trace names a line of the document, and what it said. */
export function stopped(stderr: string, { text, firstLine }: Source): Diagnostic | undefined {
  const said = panicked(stderr);
  if (!said) return undefined;
  const row = READER.exec(stderr.slice(said.index))?.[1];
  if (row === undefined) return undefined;
  const line = Number(row) - 1 + firstLine;
  const content = text.split("\n")[line] ?? "";
  const start = content.length - content.trimStart().length;
  return {
    range: {
      start: { line, character: start },
      end: { line, character: content.trimEnd().length },
    },
    severity: 1,
    source: "go",
    message: said[1] ?? "",
  };
}
