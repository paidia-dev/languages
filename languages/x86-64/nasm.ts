/**
 * NASM, the Netwide Assembler, as this package uses it: a text in, the program
 * or its errors out. Each text gets a NASM of its own, as the program keeps what
 * it read in its globals. It writes an object file with a table of lines for
 * debuggers, which linker.wasm (link.cpp) makes a program of.
 */
import type { Range } from "@paidia/protocol";
import { hiddenStart, type Linked, linkFailure, programOf } from "./link.ts";
import { type Rows, rows } from "./lines.ts";
import { type Assembled, type Assembler, Problems } from "./program.ts";
import { mask } from "./scan.ts";
import { answer, bytes, give, start, type Tool } from "./wasi.ts";

/** What Emscripten makes of NASM (nasm.js). */
export interface NasmModule {
  FS: {
    writeFile(path: string, data: string): void;
    readFile(path: string): Uint8Array<ArrayBuffer>;
  };
  callMain(args: string[]): number;
}
export type CreateNasm = (options: {
  print(line: string): void;
  printErr(line: string): void;
  instantiateWasm(
    imports: WebAssembly.Imports,
    done: (instance: WebAssembly.Instance) => void,
  ): object;
}) => Promise<NasmModule>;

interface Linker extends Tool {
  lines(): number;
  linesSize(): number;
}
interface Answer extends Linked {
  failures: { text: string; at?: number }[];
}

/** The lines of a text, those a macro or a repetition makes included, that it reads. */
const MAX_LINES = 1_000_000;

const ARGUMENTS = [
  ...["-f", "elf64", "-g", "-F", "dwarf"],
  ...["--limit-lines", String(MAX_LINES), "--limit-rep", String(MAX_LINES)],
  ...["-o", "/out.o", "/main.asm"],
];

/** NASM quotes `so'. */
const quotes = (said: string) => said.replace(/`([^`']*)'/g, "`$1`");

const REPEATS = /(?:\btimes\b|%rep\b|\bdup\b|%[xi]*(?:define|macro)\b)/i;
const ATT =
  /%(?:[re]?[abcd]x|[re]?[sd]il?|[re]?[sb]pl?|r\d+[dwb]?|[xy]mm\d+)\b|(?:^|[\s,])\$(?:0x)?\d/i;

/** A message of NASM for the reader. `line` is the text's line, without its comment. */
export function explain(said: string, line: string): string {
  const [, found = ""] = /found `(.*)'/.exec(said) ?? [];
  if (
    /^(instruction expected|expression syntax error|invalid combination)/.test(said) &&
    ATT.test(line)
  )
    return "This is the AT&T syntax, which NASM does not read: it writes `mov rax, 1`, the result first, without `%` and `$`";
  if (said.startsWith("instruction expected")) {
    const word = /^\S+/.exec(found)?.[0] ?? found;
    if (word.startsWith("."))
      return `\`${word}\` is no directive of NASM: it writes \`section .data\`, \`global _start\`, \`db\`, \`dq\``;
    return `NASM has no instruction, directive or macro \`${word}\``;
  }
  if (said.startsWith("invalid combination of opcode and operands")) {
    const name = /^(?:\s*[\w.$?@]+:)?\s*(\w+)/.exec(line)?.[1] ?? "This instruction";
    if ((line.match(/\[/g) ?? []).length > 1)
      return `\`${name}\` does not take these operands: at most one is in memory, so go through a register`;
    return `\`${name}\` does not take these operands`;
  }
  if (said.startsWith("operation size not specified"))
    return "The size is missing: write `byte`, `word`, `dword` or `qword` before the `[`";
  const missing = /^symbol `(.*)' not defined/.exec(said)?.[1];
  if (missing !== undefined) return `Nothing here is called \`${missing}\``;
  const twice = /^label `(.*)' inconsistently redefined/.exec(said)?.[1];
  if (twice !== undefined) return `\`${twice}\` is already defined`;
  const file = /(?:open include file|open file|length of file) `(.*)'/.exec(said)?.[1];
  if (file !== undefined) return `There is no file \`${file}\` here: the program is this one text`;
  if (said.startsWith("implicit DEFAULT ABS"))
    return "NASM asks to say how `[name]` is addressed: write `default rel` at the top, as 64-bit programs do, or `default abs`";
  const small = /^((?:un)?signed )?(\w+) (displacement )?exceeds bounds/.exec(said);
  if (small)
    return `The ${small[3] ? "distance in the address" : "number"} does not fit in ${small[1] === "unsigned " ? "an" : "a"} ${small[1] ?? ""}${small[2]}: the instruction gets its low bits`;
  if (said.startsWith("overall line count"))
    return `The program grows too large here: more than ${MAX_LINES.toLocaleString("en")} lines or repetitions`;
  if (/^out of memory/.test(said)) return "The program grows too large here: NASM's memory is full";
  return quotes(said).replace(/ \[-w\+[\w-]+\]$/, "");
}

/** Those that take several sizes in memory, where no register tells which. */
const SIZED =
  /^(?:inc|dec|neg|not|i?mul|i?div|mov|ad[dc]|sub|sbb|and|x?or|cmp|test|s[ha][lr]|r[co][lr]|bt[crs]?|crc32|fi?(?:ld|stp?|add|subr?|mul|divr?|comp?)|fisttp|v?cvtsi2s[sd]|vcvtt?pd2(?:ps|dq))$/i;
const REGISTER =
  /\b(?:[re]?(?:[abcd]x|[sd]i|[sb]p)|[abcd][hl]|(?:[sd]i|[sb]p)l|r(?:[89]|1[0-5])[dwb]?|[c-gs]s|[cd]r\d+)\b/i;

/**
 * Whether nothing tells the size of what a statement has in memory. NASM 3.02 then takes one by
 * itself, a byte for `mov [x], 1`, and says nothing. `own` are the names that `%define` gives,
 * which may be a register or a size.
 */
export function sizeless(line: string, own: (name: string) => boolean): boolean {
  const [, name = "", operands = ""] =
    /^\s*(?:[\w.$?@#~]+:\s*)?(?:lock\s+)?([a-z]\w*)\s+(\S.*)$/i.exec(line) ?? [];
  if (!SIZED.test(name) || !operands.includes("[") || line.includes("%")) return false;
  const others = operands.replace(/\[[^\]]*\]/g, "").replace(/,\s*cl\s*$/i, "");
  return (
    !/\b(?:byte|[dqtoy]?word)\b/i.test(operands) &&
    !(name === "crc32" ? undefined : REGISTER.exec(others)) &&
    !(others.match(/[a-z_.?$][\w.$?@#~]*/gi) ?? []).some(own)
  );
}

const SIZELESS =
  "Nothing says how many bytes this is in memory, and NASM takes a number by itself: write `byte`, `word`, `dword` or `qword` before the `[`";

export class Nasm implements Assembler {
  readonly #create: CreateNasm;
  readonly #nasm: WebAssembly.Module;
  readonly #linker: WebAssembly.Module;
  #link: Linker | undefined;

  constructor(create: CreateNasm, nasm: WebAssembly.Module, linker: WebAssembly.Module) {
    this.#create = create;
    this.#nasm = nasm;
    this.#linker = linker;
  }

  async assemble(text: string): Promise<Assembled> {
    const problems = new Problems();
    const sources = text.split("\n");
    const plain = mask(text, "nasm", "comments").split("\n");
    /** All of a line, or `word` in it. */
    const place = (line: number, word?: string): Range => {
      const source = plain[line] ?? "";
      let from = word ? source.indexOf(word) : -1;
      let to = from + (word?.length ?? 0);
      if (from < 0) {
        to = source.trimEnd().length;
        from = Math.min(source.length - source.trimStart().length, to);
      }
      return { start: { line, character: from }, end: { line, character: to } };
    };
    const lineOf = (pattern: RegExp) =>
      Math.max(
        plain.findIndex((line) => pattern.test(line)),
        0,
      );

    const said: string[] = [];
    const nasm = await this.#create({
      print: (line) => said.push(line),
      printErr: (line) => said.push(line),
      instantiateWasm: (imports, done) => {
        void WebAssembly.instantiate(this.#nasm, imports).then(done);
        return {};
      },
    });
    nasm.FS.writeFile("/main.asm", `${text}\n`);
    let object: Uint8Array | undefined;
    try {
      // It adds its own name to the list.
      if (nasm.callMain([...ARGUMENTS]) === 0) object = nasm.FS.readFile("/out.o");
    } catch {
      // It gave up in the middle; what it said is there.
    }

    for (const message of said) {
      const [, before, number, after, words = ""] =
        /^(?:(\w+): )?\/main\.asm(?::(\d+))?: (?:(\w+): )?(.*)$/.exec(message) ?? [];
      const kind = before ?? after;
      if (kind === undefined || kind === "info" || kind === "note" || kind === "debug") continue;
      const name = /`(.*?)'?$/.exec(words)?.[1] ?? "";
      const found = /`(.*?)'/.exec(words)?.[1] ?? name;
      const quoted = words.startsWith("instruction expected") ? found.replace(/\s.*/, "") : found;
      const line =
        number === undefined
          ? quoted && lineOf(new RegExp(`(?:macro|rep|if)\\w*\\s+${escaped(quoted)}`))
          : Number(number) - 1;
      const at = Math.min(Number(line), sources.length - 1);
      problems.add(kind === "warning" ? 2 : 1, place(at, quoted), explain(words, plain[at] ?? ""));
    }
    const defines = new Set(
      [...mask(text, "nasm").matchAll(/^\s*%i?x?define\s+([^\s(]+)/gim)].map(([, name]) => name),
    );
    mask(text, "nasm")
      .split("\n")
      .forEach((line, at) => {
        if (sizeless(line, (name) => defines.has(name))) problems.add(2, place(at), SIZELESS);
      });
    if (!object) {
      if (!problems.failed)
        problems.add(1, place(lineOf(REPEATS)), "NASM gives up on this text, without a reason");
      return { problems: problems.list };
    }
    if (problems.failed) return { problems: problems.list };

    this.#link ??= start<Linker>(this.#linker);
    const linker = this.#link;
    try {
      give(linker, object);
    } catch {
      this.#link = undefined;
    }
    const linked = answer<Answer>(linker);
    if (!linked) {
      problems.add(1, place(0), "The program is too large to link");
      return { problems: problems.list };
    }
    const table = rows(bytes(linker, linker.lines(), linker.linesSize()));
    for (const { text: failure, at } of linked.failures) {
      const name = /^undefined symbol '(.*)'$/.exec(failure)?.[1];
      const line = at === undefined ? undefined : lineAt(table, linked, at);
      const fallback = name
        ? new RegExp(`^(?!\\s*extern\\b).*(?<![\\w.$])${escaped(name)}(?![\\w.$])`)
        : /too large/.test(failure)
          ? /\b(?:res[bwdqtoyz]|times|align\w*|d[bwdqtoyz])\b/i
          : /section '(.*)' is/.test(failure)
            ? new RegExp(`section\\s+${escaped(/'(.*)'/.exec(failure)?.[1] ?? "")}`)
            : /unsupported|unknown|unhandled/i.test(failure)
              ? /\bwrt\b/i
              : /\S/;
      problems.add(1, place(line ?? lineOf(fallback), name), linkFailure(failure, "nasm"));
    }
    if (problems.failed) return { problems: problems.list };

    const hidden = hiddenStart(linked.labels ?? [], "global");
    if (hidden) {
      const [name, message] = hidden;
      problems.add(2, place(lineOf(new RegExp(`^\\s*${name}\\b`)), name), message);
    }
    const code = new Map([...table].map(([address, line]) => [address, place(line - 1)]));
    return {
      problems: problems.list,
      program: programOf(linked, bytes(linker, linker.file(), linker.fileSize()), code),
    };
  }
}

const escaped = (name: string) => name.replace(/[^\w]/g, "\\$&");

/** The line of the instruction that holds the address, if it is one of the code. */
function lineAt(table: Rows, { sections = [] }: Linked, at: number): number | undefined {
  if (!sections.some((s) => s.code && at >= s.start && at < s.start + s.size)) return undefined;
  let best = -1;
  for (const address of table.keys()) if (address <= at && address > best) best = address;
  const line = table.get(best);
  return line === undefined ? undefined : line - 1;
}
