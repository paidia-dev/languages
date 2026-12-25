/**
 * What Flang and lld say of a program, for the page: the compiler's messages, each with its place in
 * the document, and what its runtime prints before it stops a program that went wrong.
 */
import type { Item, Range } from "@paidia/protocol";
import type { Diagnostic } from "@paidia/worker";
import type { Ran } from "../cc/commands.ts";
import { useInIr } from "../cc/listing.ts";
import type { Source } from "../cc/source.ts";
import { MAIN } from "./source.ts";

export const stderr = (text: string, source?: Range): Item => ({
  kind: "text/x-ansi",
  data: { stream: "stderr", text },
  ...(source ? { source } : {}),
});

/** An error or a warning with what belongs to it. */
export interface Message {
  severity: "error" | "warning";
  /** Flang's words. */
  message: string;
  /** Its name for a warning: `-Wfolding-exception`. */
  code?: string;
  range?: Range;
  /** What Flang says to explain it, each with its line of the document. */
  notes: { message: string; line?: number }[];
  /** All of it as Flang prints it. */
  text: string;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: the escape of a colour
const COLOUR = /\x1b\[[\d;]*m/g;
/** `main.f90:4:2: error: …`, where a message or a note to one begins. */
const PLACE = /^\/?([^:\s][^:]*):(\d+):(\d+): (?:(error|warning|portability): )?(.*)$/;
/** The path of a file in Flang's file system, `/main.f90`, after a colour. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: the escape of a colour
const ROOT = /^((?:\x1b\[[\d;]*m)*)\//;
/** What stands first where there are errors, `error: Semantic errors in main.f90`. */
const HEADING = /^error: (?:Semantic errors in|Could not (?:scan|parse)) \S+$/;
/** How Flang's syntax errors name what they are in. */
const CONTEXT = "in the context: ";
/** What Flang says of a feature it has not got, before it stops: from its code generator. */
const TODO =
  /^(?:error: )?loc\("\/?([^"]+)":(\d+):(\d+)\): (?:error: )?(?:\S+: )?not yet implemented: (.*)$/i;
/** Those lines, and others about its own failures. */
const OWN = /^(?:LLVM ERROR: |(?:error: )?loc\()/;
/** Those of its words that name an option of its command. */
const COARRAYS = /^Multi-image features are experimental.*/;

const at = (source: Source, file: string, line: number, column: number, length = 1) => {
  const start = source.position(file, line, column);
  const end = source.position(file, line, column + length);
  return start && end && { start, end };
};

/** The messages in Flang's text, in its order, each once: with its dumps Flang says all errors twice. */
export function messages(output: string, source: Source): Message[] {
  const all: Message[] = [];
  /** The place of the last message or note, which its underline makes as long as it is. */
  let last: { file: string; line: number; column: number; of: Message; note: boolean } | undefined;
  for (const shown of output.split("\n")) {
    const line = shown.replace(COLOUR, "");
    if (line === "" || HEADING.test(line)) continue;
    const [, file = "", row, column, severity, words = ""] = PLACE.exec(line) ?? [];
    const place = { file, line: Number(row), column: Number(column) };
    const printed = `${shown.replace(ROOT, "$1")}\n`;
    const of = all.at(-1);
    if (row !== undefined && severity === undefined && of) {
      const start = source.position(file, place.line, place.column);
      of.text += printed;
      if (!words.startsWith(CONTEXT))
        of.notes.push({ message: words, ...(start ? { line: start.line } : {}) });
      last = { ...place, of, note: true };
    } else if (row !== undefined) {
      const [, message = "", code] = /^(.*?)(?: \[(-W[^\]]+)\])?$/.exec(words) ?? [];
      const range = at(source, file, place.line, place.column);
      const next: Message = {
        severity: severity === "error" ? "error" : "warning",
        message,
        ...(code === undefined ? {} : { code }),
        ...(range ? { range } : {}),
        notes: [],
        text: printed,
      };
      all.push(next);
      last = { ...place, of: next, note: false };
    } else if (last && /^\s*\^+$/.test(line)) {
      last.of.text += printed;
      const length = line.trim().length;
      const range = at(source, last.file, last.line, last.column, length);
      if (!last.note && range) last.of.range = range;
      last = undefined;
    } else if (last) last.of.text += printed;
    else
      all.push({
        severity: "error",
        message: line.replace(/^error: /, ""),
        notes: [],
        text: printed,
      });
  }
  return [...new Map(all.map((message) => [message.text, message])).values()];
}

/** What Flang says of a text, and why it stopped if it did not end by itself. */
export function said({ ok, stderr: output, stopped }: Ran, source: Source): Message[] {
  const lines = output.split("\n");
  // After a failure of LLVM's come its data.
  const failed = lines.findIndex((line) => line.startsWith("LLVM ERROR: "));
  const kept = lines
    .slice(0, failed < 0 ? undefined : failed)
    .filter((line) => !OWN.test(line) && line !== `error: ${stopped}`);
  const all = messages(kept.join("\n"), source);
  if (ok || all.some((m) => m.severity === "error")) return all;
  const own = (message: string, place?: { file: string; line: number; column: number }) => {
    const range = place && at(source, place.file, place.line, place.column);
    const where = place ? `${place.file}:${place.line}:${place.column}: ` : "";
    all.push({
      severity: "error",
      message,
      ...(range ? { range } : {}),
      notes: [],
      text: `${where}error: ${message}\n`,
    });
  };
  for (const line of lines) {
    const [, file = "", row, column, what = ""] = TODO.exec(line) ?? [];
    if (row === undefined) continue;
    const feature = what.replace(COARRAYS, "coarrays and what else needs several images");
    own(`Flang cannot compile this yet: ${feature}`, {
      file,
      line: Number(row),
      column: Number(column),
    });
  }
  if (all.some((m) => m.severity === "error")) return all;
  // Its other failures are its own, and name no place that helps.
  const why = lines.find((line) => OWN.test(line));
  own(why ? `Flang cannot compile this program: ${why}` : (stopped ?? "Flang stopped"));
  return all;
}

export const items = (messages: Message[]): Item[] =>
  messages.map(({ text, range }) => stderr(text, range));

/** `expected '='`: of what may stand at a place, the parser says each by itself. */
const EXPECTED = /^expected (.+)$/;

/** Those of one place as one message, `expected '=>', '(' or '='`; the others as they are. */
function together(messages: Message[]): Message[] {
  const places = new Map<string, { of: Message; expected: string[] }>();
  const all: Message[] = [];
  for (const message of messages) {
    const expected = EXPECTED.exec(message.message)?.[1];
    const place = JSON.stringify(message.range);
    const known = expected === undefined ? undefined : places.get(place);
    if (expected !== undefined && known) {
      if (!known.expected.includes(expected)) known.expected.push(expected);
      const last = known.expected.at(-1);
      const others = known.expected.slice(0, -1).join(", ");
      known.of.message = others === "" ? `expected ${last}` : `expected ${others} or ${last}`;
      continue;
    }
    const of = { ...message };
    all.push(of);
    if (expected !== undefined && message.range) places.set(place, { of, expected: [expected] });
  }
  return all;
}

const SEVERITY = { error: 1, warning: 2 } as const;
const TOP = { line: 0, character: 0 };

/**
 * The same for the editor. A note names its line by its text: the editor may count its lines from
 * after hidden ones. A message without a place in the document stands at its start. What the parser
 * expects at one place is one problem.
 */
export const diagnostics = (messages: Message[], source: Source): Diagnostic[] =>
  together(messages).map(({ severity, message, code, range, notes }) => ({
    range: range ?? { start: TOP, end: TOP },
    severity: SEVERITY[severity],
    source: "flang",
    message: [
      message,
      ...notes.map(({ message, line }) =>
        line === undefined || line === range?.start.line
          ? message
          : `${message}: ${source.line(line).trim()}`,
      ),
    ].join("\n"),
    ...(code === undefined ? {} : { code }),
  }));

const UNDEFINED = /^wasm-ld: error: .*undefined symbol: (.*)$/;

/** What lld says, once for each name, with the place that uses it, from LLVM's IR of the text. */
export function linkerSaid(output: string, ir: string, source: Source): Message[] {
  const all = new Map<string, Message>();
  for (const line of output.trim().split("\n")) {
    const name = UNDEFINED.exec(line)?.[1] ?? "";
    if (all.has(name || line)) continue;
    // Flang calls a procedure that has no module by its name with `_`.
    const called = name.replace(/_$/, "");
    let message = `the program uses \`${called}\`, and nothing here defines it`;
    if (name === "") message = line.replace(/^wasm-ld: (?:error|warning): /, "");
    else if (/^_FortranA(?:ExecuteCommandLine|System)$/.test(name))
      message = "a program in a page cannot run commands of a system";
    else if (name === "_FortranAfetestexcept")
      message =
        "WebAssembly keeps no record of floating-point exceptions, so no flag of them can be read";
    else if (name === "main" || name === "main(int, char**, char**)")
      message = "there is no main program here: it is what stands before `end program`";
    else if (name.startsWith("_FortranA"))
      message = `Flang's runtime has no \`${name.slice("_FortranA".length)}\` here`;
    const use = useInIr(ir, source, name);
    const range = use && source.position(use.name, use.line, use.column ?? 1);
    const place = use ? `${use.name}:${use.line}:${use.column}: ` : "";
    all.set(name || line, {
      severity: "error",
      message,
      ...(range ? { range: source.token(range) } : {}),
      notes: [],
      text: `${place}error: ${message}\n`,
    });
  }
  return [...all.values()];
}

/** How the runtime starts the text of an error, which it writes last. */
const ERROR = "fatal Fortran runtime error";

/**
 * What a program writes to its standard error, in pieces: `on` gets the program's own part of each;
 * from the start of the runtime's last words on, all is kept.
 */
export class Stderr {
  readonly #on: (text: string) => void;
  /** What may be the start of an error, then the error. */
  #kept = "";
  #failed = false;
  /** The last lines, for what the program says of its own end. */
  #last = "";

  constructor(on: (text: string) => void) {
    this.#on = on;
  }

  write(text: string): void {
    this.#kept += text;
    if (this.#failed) return;
    const from = this.#kept.indexOf(ERROR);
    this.#failed = from >= 0;
    // Before the error the runtime ends the line, in the same write. The end of a line alone does not
    // wait: a program that says more on the other stream would have it a line too late.
    let end = this.#failed ? from : this.#kept.length;
    if (this.#failed && this.#kept[end - 1] === "\n") end--;
    else if (!this.#failed)
      for (let n = Math.min(ERROR.length, end); n > 1; n--)
        if (`\n${ERROR}`.startsWith(this.#kept.slice(-n))) {
          end -= n;
          break;
        }
    this.#send(this.#kept.slice(0, end));
    this.#kept = this.#kept.slice(end);
  }

  #send(text: string): void {
    if (text === "") return;
    this.#last = `${this.#last}${text}`.slice(-2000);
    this.#on(text);
  }

  /** The program has ended: the runtime's error, with its line in the document. */
  end(source: Source): Item | undefined {
    if (!this.#failed) {
      this.#send(this.#kept);
      return undefined;
    }
    const text = this.#kept.trim().replaceAll(`(/${MAIN}`, `(${MAIN}`).replaceAll("(/", "(");
    const [, file = "", row] = /\(([^:()]+):(\d+)\)/.exec(text) ?? [];
    const start = source.position(file, Number(row), 1);
    if (!start) return stderr(`${text}\n`);
    const line = source.line(start.line);
    const from = line.length - line.trimStart().length;
    return stderr(`${text}\n`, {
      start: { line: start.line, character: from },
      end: { line: start.line, character: line.trimEnd().length },
    });
  }

  /** Whether the program has said itself how it stops: `STOP 3`, `ERROR STOP`. */
  get saysWhy(): boolean {
    return /^Fortran (?:ERROR )?STOP\b/m.test(this.#last);
  }
}
