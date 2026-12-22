/**
 * LLVM's assembler for the GNU syntax (assembler.cpp, built to assembler.wasm),
 * as this package uses it: a text in, the program or its errors out. Operands
 * are in AT&T's order, or in Intel's after `.intel_syntax noprefix`.
 */
import type { Range } from "@paidia/protocol";
import { hiddenStart, type Linked, linkFailure, programOf } from "./link.ts";
import { type Assembled, type Assembler, MORE, Problems, type Program } from "./program.ts";
import { mask } from "./scan.ts";
import { answer, bytes, give, start, type Tool } from "./wasi.ts";

/** What assembler.cpp answers. Places are bytes of the text it got. */
interface Answer extends Linked {
  /** It stopped after many errors, and these are all it says. */
  more?: true;
  instructions?: number;
  problems: {
    /** Where; in a macro's text or `.rept`'s, `use` is the statement that made it, if known. */
    at?: number;
    use?: number;
    kind: "error" | "warning" | "note";
    text: string;
    /** The line a macro or `.rept` made, and the column in it. */
    line?: string;
    column?: number;
  }[];
}

interface Llvm extends Tool {
  code(): number;
  tooLarge(): number;
}

/** The place of what the text has no place for. */
const NOWHERE = 0xffffffff;

/** The directives that make text again and again, and those that make many bytes. */
const REPEATS = /\.(rept|irpc?|macro|dcb)\b/i;
const FILLS = /\.(space|skip|zero|fill|org|l?comm|align|p2align|balign)\b/i;

/** The number of a repetition of nothing. LLVM counts to it all the same, for seconds or hours. */
const COUNT_OF_NOTHING =
  /(?<=\.rept?[^\S\n]+)[^\s;#][^\n;#]*(?=(?:#[^\n]*)?[\n;][^\S\n]*\.endr\b)/gi;

const escaped = (name: string) => name.replace(/[^\w]/g, "\\$&");

/** The places of a text: lines, and the statements in them. */
class Places {
  readonly #text: string;
  /** The text with comments and strings as spaces, and with comments alone. */
  readonly #masked: string;
  readonly #plain: string;
  /** Where each line starts. */
  readonly #lines: number[] = [0];
  /** By a byte of the text in UTF-8, its index in the string; missing if they are the same. */
  #indices: Uint32Array | undefined;

  constructor(text: string, size: number) {
    this.#text = text;
    this.#masked = mask(text, "gnu");
    this.#plain = mask(text, "gnu", "comments");
    for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1))
      this.#lines.push(at + 1);
    if (size === text.length) return;
    this.#indices = new Uint32Array(size + 1).fill(text.length);
    let byte = 0;
    let index = 0;
    for (const char of text) {
      const code = char.codePointAt(0) ?? 0;
      const length = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
      this.#indices.fill(index, byte, byte + length);
      byte += length;
      index += char.length;
    }
  }

  index(byte: number): number {
    return Math.min(this.#indices?.[byte] ?? byte, this.#text.length);
  }

  line(index: number): number {
    let low = 0;
    let high = this.#lines.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((this.#lines[middle] ?? 0) <= index) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  range([from, to]: [number, number]): Range {
    const place = (index: number) => {
      const line = this.line(index);
      return { line, character: index - (this.#lines[line] ?? 0) };
    };
    return { start: place(from), end: place(Math.max(from, to)) };
  }

  text([from, to]: [number, number]): string {
    return this.#text.slice(from, to);
  }

  /** The statement that holds `index`, without its labels and a comment. */
  statement(index: number): [from: number, to: number] {
    const line = this.#lines[this.line(index)] ?? 0;
    const next = this.#lines[this.line(index) + 1] ?? this.#text.length + 1;
    const masked = this.#masked.slice(line, next - 1);
    const from = masked.lastIndexOf(";", index - line - 1) + 1;
    const semicolon = masked.indexOf(";", index - line);
    const to = semicolon < 0 ? masked.length : semicolon;
    const labels =
      /^(?:\s*[._$A-Za-z0-9]+\s*:)*\s*/.exec(masked.slice(from, index - line))?.[0].length ?? 0;
    const start = line + from + labels;
    return [start, start + this.#plain.slice(start, line + to).trimEnd().length];
  }

  /** The word or sign at `index`; at the end of a statement, all of it. */
  word(index: number): [from: number, to: number] {
    const [start, end] = this.statement(index);
    const found = /^(?:[$%-]?[\w.$]+|"(?:\\.|[^"\\\n])*"?|\S)/.exec(this.#text.slice(index, end));
    return found ? [index, index + found[0].length] : [start, end];
  }

  /** The first place where `pattern` is in the code of the text; or -1. */
  find(pattern: RegExp, plain = false): number {
    return (plain ? this.#plain : this.#masked).search(pattern);
  }

  /**
   * What made `line`, a line in a macro's use or in a repetition: the text has it as it is, or a
   * macro has a line like it, and this is a use of that macro; else the first that repeats.
   */
  maker(line: string): number {
    const same = this.#plain.indexOf(line.trim());
    if (same >= 0) return same;
    const [directive = "", ...operands] = line.match(/[.\w$%]+/g) ?? [];
    for (const [, name = "", body = ""] of this.#masked.matchAll(
      /\.macro\s+([\w.$]+)([\s\S]*?)\.endm/gi,
    )) {
      if (!body.includes(directive)) continue;
      const uses = [
        ...this.#masked.matchAll(
          new RegExp(`(?<=(?:^|[;:\\n])[ \\t]*)${escaped(name)}(?![\\w.$])[^;\\n]*`, "g"),
        ),
      ];
      const use = uses.find(([use]) => operands.some((o) => use.includes(o))) ?? uses[0];
      if (use) return use.index;
    }
    return this.find(REPEATS);
  }
}

const quotes = (said: string) => said.replace(/'([^']*)'/g, "`$1`").replace(/\.$/, "");

/** A message of LLVM for the reader; `statement` holds the place it points at. */
export function explain(said: string, statement: string, intel: boolean): string {
  const name = /^[.\w]+/.exec(statement)?.[0] ?? "";
  const mnemonic = /^invalid instruction mnemonic '(.*)'/.exec(said)?.[1];
  if (mnemonic !== undefined) {
    if (/^(section|global|extern|bits|default|d[bwdqt]|res[bwdqt]|equ)$/i.test(mnemonic))
      return `\`${mnemonic}\` is NASM's: the GNU syntax writes \`.section .data\`, \`.globl _start\`, \`.byte\`, \`.quad\``;
    return `\`${mnemonic}\` is no instruction of x86-64, and no macro of this text`;
  }
  if (!intel && /\[|\b(?:byte|[dq]?word) ptr\b/i.test(statement) && !statement.startsWith("."))
    return "This is Intel's syntax: write `.intel_syntax noprefix` above it, or `movq 8(%rbx), %rax`, the result last";
  if (
    !intel &&
    !statement.startsWith(".") &&
    /^[^"]*\s(?:[re]?[abcd]x|[re]?[sd]i|r\d+)\b/i.test(statement)
  ) {
    if (/token|operand|without a size/.test(said))
      return "A register has a `%` before its name here: `movq $1, %rax`. Or write `.intel_syntax noprefix` above this";
  }
  if (said.startsWith("ambiguous instructions require an explicit suffix"))
    return `The size is missing: ${(said.match(/'\w+'/g) ?? []).map((one) => `\`${one.slice(1, -1)}\``).join(", ")} say it`;
  if (said.startsWith("unknown use of instruction mnemonic without a size suffix"))
    return `The size is missing: write ${["b", "w", "l", "q"].map((size) => `\`${name}${size}\``).join(", ")} for 1, 2, 4 or 8 bytes`;
  if (said.startsWith("ambiguous operand size"))
    return "The size is missing: write `byte ptr`, `word ptr`, `dword ptr` or `qword ptr` before the `[`";
  if (said.startsWith("invalid operand for instruction") || said.startsWith("too few operands"))
    return (statement.match(intel ? /\[/g : /\(/g) ?? []).length > 1
      ? `\`${name}\` does not take these operands: at most one is in memory, so go through a register`
      : `\`${name}\` does not take ${said.startsWith("too") ? "so few" : "these"} operands`;
  if (said === "unknown directive") return `\`${name}\` is no directive of LLVM's assembler`;
  // Its line has another number for the reader where the page has a setup.
  const twice = /^(?:symbol '(.*)' is already defined|redefinition of '(.*)')/.exec(said);
  if (twice) return `\`${twice[1] ?? twice[2]}\` is already defined`;
  const file = /^Could not find (?:incbin|include) file '(.*)'/.exec(said)?.[1];
  if (file !== undefined) return `There is no file \`${file}\` here: the program is this one text`;
  return quotes(said);
}

/** The bytes of an instruction that was encoded in `size`: a jump may have become a longer one. */
function sizeOf({ file, sections }: Program, address: number, size: number): number {
  const section = sections.find((s) => address >= s.start && address < s.start + s.size);
  if (size !== 2 || section?.at === undefined) return size;
  const at = section.at + address - section.start;
  if (file[at] === 0xe9) return 5;
  return file[at] === 0x0f && ((file[at + 1] ?? 0) & 0xf0) === 0x80 ? 6 : size;
}

/** WebAssembly's name for what LLVM says when its memory is full. */
const GAVE_UP = "LLVM's assembler gives up on this text, without a reason";
const GROWS =
  "The program grows too large here: a macro or a repetition has no end, or a very late one";

export class Gnu implements Assembler {
  readonly #module: WebAssembly.Module;
  #tool: Llvm | undefined;

  constructor(module: WebAssembly.Module) {
    this.#module = module;
  }

  async assemble(text: string): Promise<Assembled> {
    const read = text.replace(COUNT_OF_NOTHING, (n) => `0${n.slice(1).replace(/[ -~]/g, " ")}`);
    const input = new TextEncoder().encode(`${read}\n`);
    const places = new Places(text, input.length - 1);
    const problems = new Problems();

    this.#tool ??= start<Llvm>(this.#module);
    const tool = this.#tool;
    try {
      give(tool, input);
    } catch {
      // The module gave up, and is of no use any more; what it says of the text may be there.
      this.#tool = undefined;
    }
    const said = answer<Answer>(tool);
    if (!said) {
      const at = new DataView(tool.memory.buffer).getInt32(tool.tooLarge(), true);
      const place = places.statement(
        at >= 0 ? places.index(at) : Math.max(places.find(REPEATS), places.find(FILLS), 0),
      );
      const known = at >= 0 || REPEATS.test(places.text(place)) || FILLS.test(places.text(place));
      problems.add(1, places.range(place), known ? GROWS : GAVE_UP);
      return { problems: problems.list };
    }

    const syntax = places.find(/\.intel_syntax\b/);
    const isIntel = (at: number) => syntax >= 0 && at > syntax;
    said.problems.forEach((problem, i) => {
      const { at, use, kind, text: words, line, column = 0 } = problem;
      if (kind === "note") return;
      const severity = kind === "warning" ? 2 : 1;
      if (at !== undefined) {
        const index = places.index(at);
        const statement = places.statement(index);
        const whole = /operand|too few|out of range|ambiguous/.test(words);
        const isLink = /^undefined symbol|^unsupported|is out of range of|^section '/.test(words);
        problems.add(
          severity,
          places.range(isLink || !whole ? places.word(index) : statement),
          isLink
            ? linkFailure(words, "gnu")
            : explain(words, places.text(statement), isIntel(index)),
        );
        return;
      }
      // It is in what a macro or a repetition made: its place is the statement of the text,
      // which the assembler gives, or names in its next notes.
      let made = use;
      for (let k = i + 1; made === undefined && said.problems[k]?.kind === "note"; k++)
        made = said.problems[k]?.at;
      if (line === undefined && made === undefined) {
        const missing = /^undefined symbol '(.*)'$/.exec(words)?.[1];
        const section = /^section '(.*)' is/.exec(words)?.[1];
        const found = missing
          ? places.find(new RegExp(`(?<![\\w.$])${escaped(missing)}(?![\\w.$])`))
          : section
            ? places.find(new RegExp(`\\.(?:push)?section\\s+"?${escaped(section)}`), true)
            : /too large/.test(words)
              ? places.find(FILLS)
              : places.find(/@\w+/);
        const index = Math.max(found, 0);
        problems.add(
          severity,
          places.range(missing && found >= 0 ? places.word(index) : places.statement(index)),
          linkFailure(words, "gnu"),
        );
        return;
      }
      const from = made === undefined ? Math.max(places.maker(line ?? ""), 0) : places.index(made);
      const shown = (line ?? "").trim().replace(/\s+/g, " ");
      const message = explain(words, (line ?? "").slice(0, 200).trim(), isIntel(from));
      problems.add(
        severity,
        places.range(places.statement(from)),
        shown && column >= 0 ? `This makes \`${shown}\`: ${message}` : message,
      );
    });
    if (said.more) {
      const range = problems.list.findLast((p) => p.severity === 1)?.range;
      if (range && problems.list.at(-1)?.message !== MORE)
        problems.list.push({ range, severity: 1, message: MORE });
    }
    if (problems.failed) return { problems: problems.list };

    const hidden = hiddenStart(said.labels ?? [], ".globl");
    if (hidden) {
      const [name, message] = hidden;
      const at = places.find(new RegExp(`(?<![\\w.$])${name}(?=:)`));
      if (at >= 0) problems.add(2, places.range(places.word(at)), message);
    }
    const numbers = new Uint32Array(bytes(tool, tool.code(), 12 * (said.instructions ?? 0)).buffer);
    const code = new Map<number, Range>();
    const program = programOf(said, bytes(tool, tool.file(), tool.fileSize()), code);
    const gaps: NonNullable<Program["gaps"]> = new Map();
    for (let i = 0; i < numbers.length; i += 3) {
      const [address = 0, byte = 0, size = 0] = numbers.subarray(i, i + 3);
      if (byte === NOWHERE) {
        gaps.set(address, "align");
        continue;
      }
      code.set(address, places.range(places.statement(places.index(byte))));
      const end = address + sizeOf(program, address, size);
      if (!gaps.has(end)) gaps.set(end, "data");
    }
    // An instruction may begin there.
    for (const address of gaps.keys()) if (code.has(address)) gaps.delete(address);
    return { problems: problems.list, program: { ...program, gaps } };
  }
}
