/**
 * LLVM's assembler for A64 and its linking library (assembler.cpp, built to
 * assembler.wasm), as this package uses them: a text in, the program or its
 * errors out. What LLVM says is worded for the reader by messages.ts; the
 * instructions ASim runs are listed in forms.ts, and any other is an error here,
 * at its line.
 */
import type { Range } from "@paidia/protocol";
import { FORMS } from "./forms.ts";
import { DISTANCE, explain, MACOS, MACOS_SVC, MORE, notRun } from "./messages.ts";
import { mask } from "./scan.ts";

/** An error (1) or a warning (2) of the assembler, at its place in the text. */
export interface Problem {
  range: Range;
  severity: 1 | 2;
  message: string;
}

export interface Section {
  name: string;
  start: number;
  end: number;
  code: boolean;
}

/** The shape of a cache that `.cache` asks for, in ASim's words. */
export interface CacheShape {
  blocksize: number;
  nlines: number;
  nways: number;
  replacement_strategy: string;
  write_back: boolean;
}

/** A program without errors. */
export interface Program {
  /** The memory it starts with, from address 0: its code, what it may only read, its data. */
  image: Uint8Array<ArrayBuffer>;
  /** The end of what it may only read, its code included. */
  writable: number;
  /** The address of its first instruction: `_start`, else `main`, else the first there is. */
  entry: number;
  /** Each instruction's place in the text, by its address. */
  code: Map<number, number>;
  sections: Section[];
  /** The labels and their addresses, in the order of these. */
  labels: [name: string, address: number][];
  /** Addresses and the words `.mverify` expects there. */
  expected: [address: number, word: number][];
  caches: CacheShape[];
  /** The place in the text of the statement at `index`. */
  rangeOf(index: number): Range;
}

export interface Assembled {
  problems: Problem[];
  /** Missing if a problem is an error. */
  program?: Program;
}

/** What assembler.cpp answers. Places are bytes of the text it got. */
interface Answer {
  /** It stopped after many errors, and these are all it says. */
  more?: true;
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
  /** LLVM's names of the instructions' forms, with ` #` where a number stands for a label. */
  forms: string[];
  instructions: number;
  size?: number;
  writable?: number;
  /** `bytes`, in hexadecimal, are of the sections outside the memory. */
  sections?: { name: string; start?: number; size: number; code: boolean; bytes?: string }[];
  labels?: [string, number][];
}

interface Exports {
  memory: WebAssembly.Memory;
  _initialize(): void;
  room(size: number): number;
  assemble(): void;
  answer(): number;
  answerSize(): number;
  image(): number;
  code(): number;
  tooLarge(): number;
}

/** `made` for each name of a system register that ASim has alone, else `other`. */
const byRegister = (made: Record<string, string>, other: string) =>
  Object.entries(made)
    .flatMap(([name, line]) => [name, name.toUpperCase()].map((n) => [n, line]))
    .reduceRight(
      (rest, [name, line]) => `.ifc \\register,${name}\n${line}\n.else\n${rest}\n.endif`,
      other,
    );

/**
 * ASim's own names, as macros before the program. `msr` and `mrs` take its
 * system registers: numbers no processor uses, which ASim reads as its console
 * and its count of instructions. The assembler tells a macro's name in small
 * letters from an instruction's in others, so `mSr` is the instruction.
 */
const PRELUDE = [
  ...["msr", "MSR"].map(
    (name) => `.macro ${name} register, value:vararg
${byRegister({ console: "mSr S2_0_C0_C0_1,\\value" }, "mSr \\register,\\value")}
.endm
`,
  ),
  ...["mrs", "MRS"].map(
    (name) => `.macro ${name} value, register:vararg
${byRegister(
  { console: "mRs \\value,S2_0_C0_C0_1", cycles: "mRs \\value,S2_0_C0_C0_3" },
  "mRs \\value,\\register",
)}
.endm
`,
  ),
  `.macro .mverify address:req, words:vararg
.pushsection .asim.mverify,"",@progbits
.irp word, \\words
.quad \\address
.quad \\word
.endr
.quad -1, -1
.popsection
.endm
.macro .cache words:req, lines:req, ways:req, replacement:req, writes:req
.pushsection .asim.cache,"",@progbits
.word \\words, \\lines, \\ways
.asciz "\\replacement \\writes"
.popsection
.endm
`,
].join("");

/** The errors, and the warnings, of one text that are shown. */
const MAX_PROBLEMS = 300;

/** The directives that make text again and again, and those that make many bytes. */
const REPEATS = /\.(rept|irpc?|macro|dcb)\b/i;
const FILLS = /\.(space|skip|zero|fill|org|l?comm|align|p2align|balign)\b/i;
/** The parts of an address that do not link here: all but these two. */
const PARTS = /:(?!(?:lo12|pg_hi21):)\w+:|%\w+\(/i;

const escaped = (name: string) => name.replace(/[^\w]/g, "\\$&");

/** WASI's answer to all it does not have here: files, clocks, a process. */
const BADF = 8;

function start(module: WebAssembly.Module): Exports {
  const wasi: Record<string, (...args: number[]) => number> = {};
  for (const { name } of WebAssembly.Module.imports(module)) wasi[name] = () => BADF;
  wasi["environ_sizes_get"] = (count = 0, size = 0) => {
    const view = new DataView(exports.memory.buffer);
    view.setUint32(count, 0, true);
    view.setUint32(size, 0, true);
    return 0;
  };
  wasi["environ_get"] = () => 0;
  const instance = new WebAssembly.Instance(module, { wasi_snapshot_preview1: wasi });
  const exports = instance.exports as unknown as Exports;
  exports._initialize();
  return exports;
}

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

  constructor(text: string, bytes: number) {
    this.#text = text;
    this.#masked = mask(text);
    this.#plain = mask(text, "comments");
    for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1))
      this.#lines.push(at + 1);
    if (bytes === text.length) return;
    this.#indices = new Uint32Array(bytes + 1).fill(text.length);
    let byte = 0;
    let index = 0;
    for (const char of text) {
      const code = char.codePointAt(0) ?? 0;
      const size = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
      this.#indices.fill(index, byte, byte + size);
      byte += size;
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

  range(from: number, to: number): Range {
    const place = (index: number) => {
      const line = this.line(index);
      return { line, character: index - (this.#lines[line] ?? 0) };
    };
    return { start: place(from), end: place(Math.max(from, to)) };
  }

  /** From `index` to the end of its statement, without a comment. */
  statement(index: number): [from: number, to: number] {
    const line = this.#lines[this.line(index) + 1] ?? this.#text.length + 1;
    const next = this.#masked.slice(index, line - 1).indexOf(";");
    const end = next < 0 ? line - 1 : index + next;
    return [index, index + this.#plain.slice(index, end).trimEnd().length];
  }

  /** The start of the statement that holds `index`, after its labels. */
  statementStart(index: number): number {
    const line = this.#lines[this.line(index)] ?? 0;
    const from = line + this.#masked.slice(line, index).lastIndexOf(";") + 1;
    const labels =
      /^(?:\s*[._$A-Za-z0-9]+\s*:)*\s*/.exec(this.#masked.slice(from, index))?.[0] ?? "";
    return from + labels.length;
  }

  /** The word or sign at `index`; at the end of a statement, all of it. */
  word(index: number): [from: number, to: number] {
    const [, end] = this.statement(index);
    const found = /^(?:#?-?[\w.$]+|"(?:\\.|[^"\\\n])*"?|\S)/.exec(this.#text.slice(index, end));
    return found ? [index, index + found[0].length] : this.statement(this.statementStart(index));
  }

  /** The place where `pattern` is in the code of the text, the `n`th from 0 if there are so many; or -1. */
  find(pattern: RegExp, n = 0): number {
    const all = [...this.#masked.matchAll(new RegExp(pattern, "gi"))];
    return (all[n] ?? all[0])?.index ?? -1;
  }

  /** The `n`th statement that begins the section `name`; for a name that a macro made, the first of any. */
  section(name: string, n: number): number {
    const sections = /\.(?:push)?section\s+(?:"([^"\n]+)"|([^\s",]+))|\.(?:text|data|bss)\b/g;
    const all = [...this.#plain.matchAll(sections)];
    const its = all.filter(([said, quoted, plain]) => (quoted ?? plain ?? said) === name);
    const made = all.find(([said]) => said.includes("\\"));
    return (its[n] ?? its[0] ?? made)?.index ?? -1;
  }

  /**
   * What made `line`, a line in a macro's use or in a repetition: the text has it as it is, or a
   * macro has a line like it, and this is a use of that macro; else the first that repeats.
   */
  maker(line: string): number {
    const same = this.#plain.indexOf(line.trim());
    if (same >= 0) return same;
    const [directive = "", ...operands] = line.match(/[.\w$]+/g) ?? [];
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

const REPLACEMENTS = ["lru", "fifo", "random", "cycle"];
const WRITES = ["writeback", "writethrough"];

/** The caches of `.asim.cache`, or what is wrong with one. */
function caches(bytes: Uint8Array): CacheShape[] | string {
  const view = new DataView(bytes.buffer);
  const found: CacheShape[] = [];
  for (let at = 0; at < bytes.length; ) {
    const [blocksize, nlines, nways] = [0, 4, 8].map((k) => view.getUint32(at + k, true));
    const end = bytes.indexOf(0, at + 12);
    const [replacement = "", writes = ""] = new TextDecoder()
      .decode(bytes.subarray(at + 12, end))
      .toLowerCase()
      .split(" ");
    at = end + 1;
    const power = (n: number | undefined) =>
      n !== undefined && n > 0 && n <= 65536 && !(n & (n - 1));
    if (!blocksize || !power(blocksize) || !nlines || !power(nlines))
      return "The words of a line and the lines of a cache are powers of 2, 65536 at most";
    if (!nways || nways > 64) return "A cache has 1 to 64 ways";
    if (!REPLACEMENTS.includes(replacement))
      return `What a cache replaces is one of ${REPLACEMENTS.map((r) => `\`${r}\``).join(", ")}`;
    if (!WRITES.includes(writes))
      return `How a cache writes is one of ${WRITES.map((r) => `\`${r}\``).join(", ")}`;
    found.push({
      blocksize,
      nlines,
      nways,
      replacement_strategy: replacement,
      write_back: writes === "writeback",
    });
  }
  return found;
}

/**
 * The words of `.asim.mverify`: pairs of an address and a word, each list ended by -1, -1; or
 * the number, from 0, of a list with a word of more than 32 bits.
 */
function expected(bytes: Uint8Array): [number, number][] | number {
  const view = new DataView(bytes.buffer);
  const found: [number, number][] = [];
  let word = 0;
  let list = 0;
  for (let at = 0; at + 16 <= bytes.length; at += 16) {
    const address = view.getBigInt64(at, true);
    const value = view.getBigInt64(at + 8, true);
    if (address === -1n) {
      word = 0;
      list++;
    } else if (value < -(2n ** 31n) || value >= 2n ** 32n) return list;
    else found.push([Number(address) + 4 * word++, Number(BigInt.asUintN(32, value))]);
  }
  return found;
}

const fromHex = (hex = "") =>
  Uint8Array.from({ length: hex.length / 2 }, (_, i) => Number.parseInt(hex.substr(2 * i, 2), 16));

export class Assembler {
  readonly #module: WebAssembly.Module;
  #exports: Exports | undefined;

  constructor(module: WebAssembly.Module) {
    this.#module = module;
  }

  assemble(text: string): Assembled {
    const program = new TextEncoder().encode(`${text}\n`);
    const before = PRELUDE.length;
    const places = new Places(text, program.length - 1);
    const index = (byte: number) => places.index(Math.max(byte - before, 0));

    this.#exports ??= start(this.#module);
    const wasm = this.#exports;
    try {
      const room = wasm.room(before + program.length);
      const bytes = new Uint8Array(wasm.memory.buffer, room);
      new TextEncoder().encodeInto(PRELUDE, bytes);
      bytes.set(program, before);
      wasm.assemble();
    } catch {
      // The module gave up, and is of no use any more; what it says of the text may be there.
      this.#exports = undefined;
    }
    if (wasm.answerSize() === 0) {
      const at = new DataView(wasm.memory.buffer).getInt32(wasm.tooLarge(), true);
      const [from, to] = places.statement(
        at >= before ? index(at) : Math.max(places.find(REPEATS), 0),
      );
      const message =
        REPEATS.test(text.slice(from, to)) || at >= before
          ? "The program grows too large here: a macro or a repetition has no end, or a very late one"
          : "LLVM's assembler gives up on this text, without a reason";
      return { problems: [{ range: places.range(from, to), severity: 1, message }] };
    }

    const read = (at: number, size: number) => new Uint8Array(wasm.memory.buffer, at, size).slice();
    const answer = JSON.parse(
      new TextDecoder().decode(read(wasm.answer(), wasm.answerSize())),
    ) as Answer;
    const code = new Uint32Array(read(wasm.code(), 12 * answer.instructions).buffer);

    const problems: Problem[] = [];
    const seen = new Set<string>();
    const counts = { 1: 0, 2: 0 };
    const add = (severity: 1 | 2, [from, to]: [number, number], message: string) => {
      const key = `${from} ${message}`;
      if (seen.has(key) || counts[severity] > MAX_PROBLEMS) return;
      seen.add(key);
      const last = ++counts[severity] > MAX_PROBLEMS;
      problems.push({ range: places.range(from, to), severity, message: last ? MORE : message });
    };
    const statement = (at: number) => places.statement(at);
    const source = (at: number) => {
      const [from, to] = statement(places.statementStart(at));
      return text.slice(from, to);
    };

    /** The place of a problem that has none in the text: it is about a name, a section, or a line that was made. */
    const placeOf = (said: string, line: string | undefined): number => {
      const missing = /^undefined symbol '(.*)'$/.exec(said)?.[1];
      const named = missing
        ? places.find(new RegExp(`(?<![\\w.$])${escaped(missing)}(?![\\w.$])`))
        : -1;
      if (named >= 0) return named;
      const [, about, section] =
        /^(section|two sections of code are called) '(.*?)'/.exec(said) ?? [];
      if (section) return places.section(section, about === "section" ? 0 : 1);
      if (said.startsWith("Unsupported")) return places.find(PARTS);
      return line === undefined
        ? places.find(/too large/.test(said) ? FILLS : /\S/)
        : places.maker(line);
    };

    // LLVM may say two things of one place: of an operand the second tells more, else the first.
    const errors = answer.problems.filter(({ kind }) => kind === "error");
    const less = new Set(
      errors.filter((problem, i) => {
        const operand = problem.text === "unknown token in expression";
        const other = errors[operand ? i + 1 : i - 1];
        return (
          (operand
            ? other?.text === "invalid operand"
            : problem.text.startsWith("unexpected token")) &&
          (["at", "line", "column"] as const).every((key) => other?.[key] === problem[key])
        );
      }),
    );
    answer.problems.forEach((problem, i) => {
      const { at, use, kind, text: said, line, column = 0 } = problem;
      if (kind === "note" || less.has(problem)) return;
      const severity = kind === "warning" ? 2 : 1;
      if (at !== undefined) {
        const word = places.word(index(at));
        const marked = text.slice(...word);
        const told = explain(said, marked, source(index(at)));
        add(
          severity,
          told.whole ? statement(places.statementStart(index(at))) : word,
          told.message,
        );
        return;
      }
      // It is in what a macro or a repetition made: its place is the statement of the text,
      // which the assembler gives, or names in its next notes.
      let made = use;
      for (let k = i + 1; made === undefined && answer.problems[k]?.kind === "note"; k++)
        made = answer.problems[k]?.at;
      const from = places.statementStart(
        made === undefined ? Math.max(placeOf(said, line), 0) : index(made),
      );
      const used = source(from);
      if (line === undefined || /^(msr|mrs|\.mverify|\.cache)\b/i.test(used)) {
        add(severity, statement(from), explain(said, used, used).message);
        return;
      }
      const { message } = explain(
        said,
        /^[^\s,[\]]+/.exec(line.slice(column))?.[0] ?? line,
        line.trim(),
      );
      const shown = line.trim().replace(/\s+/g, " ");
      add(severity, statement(from), `This makes \`${shown}\`: ${message}`);
    });

    // What LLVM assembles and ASim does not run.
    for (let i = 0; i < code.length; i += 3) {
      const at = index(code[i + 1] ?? 0);
      const [form = "", number] = (answer.forms[code[i + 2] ?? 0] ?? "").split(" #");
      const line = source(at);
      if (!FORMS.has(form)) {
        add(1, statement(at), notRun(line, form));
        continue;
      }
      if (form === "SVC" && Number(/^svc\s+#?(\w+)/i.exec(line)?.[1]) === MACOS_SVC)
        add(2, statement(at), MACOS);
      if (number !== undefined) add(2, statement(at), DISTANCE);
      const zero = /(?<![\w.$])([wx])31(?![\w.$])/i.exec(line);
      if (zero) add(2, statement(at), `The usual name of \`${zero[0]}\` is \`${zero[1]}zr\``);
    }
    if (answer.more) {
      const range = problems.findLast((p) => p.severity === 1)?.range;
      if (range && counts[1] <= MAX_PROBLEMS) problems.push({ range, severity: 1, message: MORE });
    }

    // Words without an instruction: nothing here says what they do.
    const raw = places.find(/(?<![\w.$])\.inst\b/);
    if (raw >= 0)
      add(1, statement(raw), "`.inst` does not run here: write the instruction by its name");

    const { size, writable = 0 } = answer;
    if (size === undefined) return { problems };
    // ASim fetches whole words, at multiples of 4.
    let last = -8;
    for (let i = 0; i < code.length; i += 3) {
      const address = code[i] ?? 0;
      if (address % 4 && address !== last + 4)
        add(
          1,
          statement(index(code[i + 1] ?? 0)),
          `This instruction is at 0x${address.toString(16)}, no multiple of 4, because of the data before it: put \`.align 2\` between them`,
        );
      last = address;
    }

    const apart = (name: string) =>
      (answer.sections ?? [])
        .filter((s) => s.name === name)
        .reduce((all, s) => all + (s.bytes ?? ""), "");
    const shapes = caches(fromHex(apart(".asim.cache")));
    if (typeof shapes === "string")
      add(1, statement(Math.max(places.find(/\.cache\b/), 0)), shapes);
    const words = expected(fromHex(apart(".asim.mverify")));
    if (typeof words === "number") {
      const at = Math.max(places.find(/\.mverify\b/, words), 0);
      add(1, statement(at), "`.mverify` compares words of 32 bits, and one here has more");
    }
    if (typeof shapes === "string" || typeof words === "number" || counts[1] > 0)
      return { problems };

    // The sections of the memory, without those that have nothing in them.
    const sections = (answer.sections ?? [])
      .filter((s) => s.start !== undefined && s.size > 0)
      .map(({ name, start = 0, size, code }) => ({ name, start, end: start + size, code }))
      .sort((a, b) => a.start - b.start);
    // `$x` and `$d` are the assembler's own: here starts code, here starts data.
    const labels = (answer.labels ?? [])
      .filter(([name]) => !/^\$[xd](\.|$)/.test(name))
      .sort((a, b) => a[1] - b[1]);
    const first = ["_start", "main"]
      .map((name) => labels.find((label) => label[0] === name)?.[1])
      .find((address) => address !== undefined);
    const instructions = new Map<number, number>();
    for (let i = 0; i < code.length; i += 3)
      instructions.set(code[i] ?? 0, index(code[i + 1] ?? 0));
    return {
      problems,
      program: {
        image: read(wasm.image(), size),
        writable,
        entry: first ?? 0,
        code: instructions,
        sections,
        labels,
        expected: words,
        caches: shapes,
        rangeOf: (at) => places.range(...statement(at)),
      },
    };
  }
}
