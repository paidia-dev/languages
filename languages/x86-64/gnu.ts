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
    /** Where, if that is known. */
    at?: number;
    kind: "error" | "warning";
    text: string;
    /** The line a macro or a repetition made there, if it is another than the text's. */
    line?: string;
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

/** A shift by a count that is written as a number. */
const SHIFT = /(<<|>>)[^\S\n]*(-?[^\S\n]*\d\w*)/g;

/** The number of a repetition of nothing. LLVM counts to it all the same, for seconds or hours. */
const COUNT_OF_NOTHING =
  /(?=[^\s;#])(?<=\.rept?[^\S\n]+)[^\n;#]+(?=(?:#[^\n]*)?[\n;][^\S\n]*\.endr\b)/gi;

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

  /** The last `.if` without its `.endif`; or -1. */
  openIf(): number {
    const open: number[] = [];
    for (const { 0: word, index } of this.#masked.matchAll(/\.(?:if|endif\b)/gi))
      if (/^\.if/i.test(word)) open.push(index);
      else open.pop();
    return open.at(-1) ?? -1;
  }

  /** The shifts by a count that LLVM takes for another, without a word. */
  *shifts(): Generator<[from: number, to: number, message: string]> {
    for (const { 0: shift, 1: sign, 2: count = "", index } of this.#masked.matchAll(SHIFT)) {
      const by = Number(count.replace(/\s/g, ""));
      if (by < 0 || by > 63)
        yield [
          index,
          index + shift.length,
          `A shift is by 0 to 63 bits here: \`${sign} ${by}\` gives a wrong number`,
        ];
    }
  }

  /**
   * The arguments of macros and `.irp` that are one for LLVM's assembler and not for GNU's: those with
   * a space beside a `-` or a `*`, outside of parentheses.
   */
  *splits(): Generator<[from: number, to: number, message: string]> {
    const names = new Set([".irp"]);
    for (const [, name = "", parameters = ""] of this.#masked.matchAll(
      /\.macro\s+([\w.$]+)([^\n;]*)/gi,
    ))
      if (!/:\s*vararg/i.test(parameters)) names.add(name);
    for (const found of this.#masked.matchAll(/(?:^|[;:\n])[ \t]*([\w.$]+)/g)) {
      const { 0: before, 1: name = "" } = found;
      if (!names.has(name)) continue;
      const index = found.index + before.length - name.length;
      let depth = 0;
      const given = this.#masked
        .slice(index + name.length, this.statement(index)[1])
        .replace(/[()]|[^()]+/g, (part) => {
          if (part === "(") depth++;
          const shown = depth === 0 ? part : ")".repeat(part.length);
          if (part === ")" && depth > 0) depth--;
          return shown;
        });
      const one =
        /(?<![\w.$])(?:[\w.$]+[ \t]+[-*][ \t]*[\w.$%]*|(?:[\w.$]+[ \t]*)?[-*][ \t]+[\w.$%]+)/.exec(
          given,
        );
      if (!one) continue;
      const from = index + name.length + one.index;
      const argument = this.#text.slice(from, from + one[0].length);
      yield [
        from,
        from + argument.length,
        `This is one argument here, but not for GNU's assembler: write \`${argument.replace(/\s/g, "")}\`, or \`,\` between two`,
      ];
    }
  }
}

const quotes = (said: string) => said.replace(/'([^']*)'/g, "`$1`").replace(/\.$/, "");

/** A message of LLVM for the reader; `statement` holds the place it points at. */
export function explain(said: string, statement: string, intel: boolean): string {
  const name = /^[.\w]+/.exec(statement)?.[0] ?? "";
  if (said === "a number of so many digits")
    return "More than 1000 digits in a row are taken in quotes only";
  if (said === "a value of too many names") return "This value is made of too many names";
  if (said === "a number too large for its bytes")
    return `This number is too large for \`${name}\``;
  if (said === "a register as the count of a shift")
    return `The count of a shift is a number or \`${intel ? "cl" : "%cl"}\``;
  const length = /^the length '(.*)' is not known here$/.exec(said)?.[1];
  if (length !== undefined)
    return `The value of \`${length}\` is not known yet here, and this would read the memory at that address: write \`offset ${length}\``;
  const pushed = /^a push of (.*)$/.exec(said)?.[1];
  if (
    pushed !== undefined ||
    (/^pushq?$/i.test(name) &&
      /^invalid operand/.test(said) &&
      /^\w+\s+\$?-?\d\w*$/.test(statement))
  )
    return /^pushw|word ptr/i.test(statement)
      ? `\`${pushed}\` does not fit in 16 bits`
      : `\`${name}\` takes a number of 32 bits with its sign: bring a larger one to a register first`;
  const mnemonic = /^invalid instruction mnemonic '(.*)'/.exec(said)?.[1];
  if (mnemonic !== undefined) {
    if (/^(section|global|extern|bits|default|d[bwdqt]|res[bwdqt]|equ)$/i.test(mnemonic))
      return `\`${mnemonic}\` is NASM's: the GNU syntax writes \`.section .data\`, \`.globl _start\`, \`.byte\`, \`.quad\``;
    return `LLVM's assembler has no instruction \`${mnemonic}\`, and this text no macro of that name`;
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
  if (
    /^instruction requires: Not 64-bit mode/.test(said) ||
    /^(?:pusha|popa|aaa|aas|daa|das|bound|into|lds|les)[lw]?$/i.test(name)
  )
    return `x86-64 has no \`${statement}\`: it is of the older modes`;
  if (said.startsWith("ambiguous instructions require an explicit suffix"))
    return `The size is missing: ${(said.match(/'\w+'/g) ?? []).map((one) => `\`${one.slice(1, -1)}\``).join(", ")} say it`;
  if (said.startsWith("unknown use of instruction mnemonic without a size suffix"))
    return `The size is missing: write ${["b", "w", "l", "q"].map((size) => `\`${name}${size}\``).join(", ")} for 1, 2, 4 or 8 bytes`;
  if (intel && /\boffset\s+flat:/i.test(statement))
    return "Write `offset` alone before a name: `flat:` is GCC's";
  if (said.startsWith("ambiguous operand size"))
    return "The size is missing: write `byte ptr`, `word ptr`, `dword ptr` or `qword ptr` before the `[`";
  if (
    said.startsWith("invalid operand") &&
    (intel
      ? /^(?:sh|sa|ro|rc)[lr]\s.*,\s*(?!cl\b)[a-z]/i
      : /^(?:sh|sa|ro|rc)[lr][bwlq]?\s+%(?!cl\b)/i
    ).test(statement)
  )
    return `The count of a shift is a number or \`${intel ? "cl" : "%cl"}\``;
  if (said.startsWith("invalid operand for instruction") || said.startsWith("too few operands"))
    return (statement.match(intel ? /\[/g : /\(/g) ?? []).length > 1
      ? `\`${name}\` does not take these operands: at most one is in memory, so go through a register`
      : `\`${name}\` does not take ${said.startsWith("too") ? "so few" : "these"} operands`;
  if (said === "unknown directive") return `\`${name}\` is no directive of LLVM's assembler`;
  if (said.startsWith("single quote way too long"))
    return 'Single quotes hold one character here: write a text as `.ascii "text"`';
  if (said.startsWith("unmatched .ifs or .elses")) return "This `.if` has no `.endif`";
  if (/^Encountered a \.(?:endif|else)/.test(said))
    return `This \`${name}\` has no \`.if\` before it`;
  if (said.startsWith("cannot use more than one symbol in memory operand"))
    return "An address has at most one name in it. For a distance write `.set size, end - start` above, and use `size`";
  if (said.startsWith("'.fill' directive pattern has been truncated"))
    return "`.fill` fills 4 bytes of each at most: the rest are zeros";
  const depth = /^macros cannot be nested more than (\d+)/.exec(said)?.[1];
  if (depth !== undefined) return `Macros use each other here more than ${depth} levels deep`;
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
  "The program grows too large here. Does a macro or a repetition end, and soon enough?";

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
    for (const { at, kind, text: words, line } of said.problems) {
      const severity = kind === "warning" ? 2 : 1;
      if (at !== undefined && line === undefined) {
        const open = words.startsWith("unmatched .ifs") ? places.openIf() : -1;
        const index = open >= 0 ? open : places.index(at);
        const statement = places.statement(index);
        const whole =
          /operand|too few|out of range|ambiguous|count of a shift|not known here|^a push|^unmatched/.test(
            words,
          );
        const isLink = /^undefined symbol|^unsupported|is out of range of|^section '/.test(words);
        problems.add(
          severity,
          places.range(isLink || !whole ? places.word(index) : statement),
          isLink
            ? linkFailure(words, "gnu")
            : explain(words, places.text(statement), isIntel(index)),
        );
        continue;
      }
      if (line === undefined) {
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
        continue;
      }
      // A macro or a repetition made it.
      const from = at === undefined ? Math.max(places.find(REPEATS), 0) : places.index(at);
      const shown = line.trim().replace(/\s+/g, " ");
      const message = explain(words, line.trim(), isIntel(from));
      problems.add(
        severity,
        places.range(places.statement(from)),
        shown ? `This makes \`${shown}\`: ${message}` : message,
      );
    }
    for (const [from, to, message] of [...places.shifts(), ...places.splits()])
      problems.add(2, places.range([from, to]), message);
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
