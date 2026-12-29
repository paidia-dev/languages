/** Watches a program's steps (../steps.ts) in the machine. */
import { type Group, parts, type Seen, Steps } from "../steps.ts";
import { dataOf, type Store } from "../steps-memory.ts";
import {
  bitsOf,
  type Cell,
  decimal,
  flags,
  hex,
  number,
  type Place,
  real,
  type Value,
  values,
} from "../steps-values.ts";
import type { Printed } from "../trace.ts";
import { type Console, execute, type Outcome } from "./execute.ts";
import { labelAt } from "./faults.ts";
import { STARTUP } from "./link.ts";
import { GENERAL, type Machine } from "./machine.ts";
import type { Program, Syntax } from "./program.ts";
import { mask } from "./scan.ts";
import { FLAGS, NAMES } from "./show.ts";

const SP = GENERAL.indexOf("rsp");
/** How large Linux makes the stack. */
const STACK_SIZE = 8 << 20;
/** The registers that a function gives back as it found them. */
const SAVED = new Set(["rbx", "rbp", "r12", "r13", "r14", "r15"]);
/** What a system call writes over. */
const SPOILS = ["rcx", "r11"];
/** The flags that programs go by; and those that few do, with the instructions that read or set them. */
const MAIN_FLAGS = ["ZF", "SF", "CF", "OF"];
const MORE_FLAGS: [name: string, used: RegExp][] = [
  ["PF", /\b(?:j|set|cmov)n?p[eo]?\b|\b(?:pushf|lahf)/],
  ["AF", /\b(?:pushf|lahf)/],
  ["DF", /\b(?:std|cld|pushf)/],
];

/** What a vector holds: numbers of `size` bytes. */
interface Lanes {
  size: number;
  isReal: boolean;
  /** One number, and what is above it is of no use. */
  isOne?: boolean;
}

const SIZES: Record<string, number> = { b: 1, w: 2, d: 4, q: 8 };

/** Moves the numbers of a vector, and makes no others. */
const COPY =
  /^v?(?:mov(?:[au]p|dq|[dq]$|nt|[hs][hl]?dup)|lddqu|broadcast|p?blend|pshuf|p?unpck|shufp|p?alignr|p[sr][lr]ldq|perm|extract|insert)/;

/**
 * What an instruction puts into a vector or stores of one: by its name, by what its operands hold, the source first,
 * and by what lies at the address that it loads from.
 */
function lanesOf(name: string, operands: (Lanes | undefined)[], loaded?: Lanes): Lanes | undefined {
  const held = operands.find(Boolean);
  if (COPY.test(name) && (loaded ?? held)) return loaded ?? held;
  const [, whole = ""] = /^v?p(?!and)\w*([bwdq])$/.exec(name) ?? [];
  if (whole) return { size: SIZES[whole] ?? 1, isReal: false };
  if (/^v?cvtt?p[sd]2dq$/.test(name)) return { size: 4, isReal: false };
  const [, moved = ""] = /^v?mov([dq])$/.exec(name) ?? [];
  if (moved) return { size: SIZES[moved] ?? 8, isReal: false, isOne: true };
  // One bit at a time: any vector.
  if (held && /^v?p?(?:x?or|andn?)/.test(name)) return held;
  const [, count, precision] = /([sp])([sd])[lq]?$/.exec(name) ?? [];
  if (!precision) return held;
  return { size: precision === "d" ? 8 : 4, isReal: true, isOne: count === "s" };
}

/** A vector's numbers, the lowest first; its bits, eight bytes each, where nothing says what it holds. */
function vector(bytes: Uint8Array, lanes: Lanes | undefined): Value {
  const width = 8 * (lanes?.size ?? 8);
  const count = (8 * bytes.length) / width;
  const all = Array.from({ length: count }, (_, i) =>
    bitsOf(bytes.subarray((i * width) / 8, ((i + 1) * width) / 8)),
  );
  if (!lanes) return all.some(Boolean) ? values(all.map((bits) => hex(bits))) : { value: "0" };
  const isOne = lanes.isOne && !all.slice(1).some(Boolean);
  return values(
    (isOne ? all.slice(0, 1) : all).map((bits) =>
      lanes.isReal ? real(bits, width) : number(bits, width).value,
    ),
  );
}

/** The register that a statement stores from: AT&T's syntax, which marks registers with `%`, has it first. */
function stored(statement: string): string | undefined {
  const [, first] = /^\w+\s+%(\w+)\s*(?:,|$)/.exec(statement) ?? [];
  const [, last] = /[\s,](\w+)\s*$/.exec(statement) ?? [];
  const name = (statement.includes("%") ? first : last)?.toLowerCase() ?? "";
  return GENERAL.find((_, i) => NAMES[i]?.includes(name));
}

/** Runs the program an instruction at a time, to its end or until there are steps enough. */
export async function watch(
  {
    machine,
    program,
    text,
    syntax,
  }: { machine: Machine; program: Program; text: string; syntax: Syntax },
  io: Omit<Console, "print">,
  /** The line of an address, in words. */
  line: (at: number) => string,
  firstLine: number,
): Promise<{ steps: Steps | undefined; outcome: Outcome }> {
  const { code, gaps, sections, labels, file } = program;
  const lines = text.split("\n");
  const top = Number(machine.top);
  const bottom = top - STACK_SIZE;
  const part = parts(
    new Map(Array.from(code, ([at, { start }]) => [at, `${start.line}:${start.character}`])),
  );
  const starts = [...code.keys(), ...(gaps?.keys() ?? [])].sort((a, b) => a - b);
  const following = new Map(starts.map((at, i) => [at, starts[i + 1]]));
  const label = (at: number) => labelAt(program, at) ?? (at >= bottom && at <= top ? "stack" : "");

  const known = new Map<bigint, Place | undefined>();
  const find = (at: number): Place | undefined => {
    const section = sections.find(({ start, size }) => at >= start && at <= start + size);
    if (section?.name === STARTUP) return { name: "the caller of main" };
    if (section) {
      const range = code.get(at);
      return {
        // One that ends a section is in none.
        name: labelAt(program, at) ?? labels.find(([, address]) => address === at)?.[0],
        range: range && range.start.line >= firstLine ? range : undefined,
      };
    }
    return at >= bottom && at < top + STACK_SIZE ? {} : undefined;
  };
  const leads = (bits: bigint) => {
    if (!known.has(bits)) known.set(bits, find(Number(bits)));
    return known.get(bits);
  };

  const names = GENERAL.map(
    (_, i) => (new RegExp(`\\bymm${i}\\b`, "i").test(text) ? "ymm" : "xmm") + i,
  );
  const data = dataOf(
    text,
    2,
    labels,
    sections.flatMap(({ start, size, code: isCode }) =>
      isCode ? [] : [{ start, end: start + size }],
    ),
  );
  /** What each vector holds, by its number. */
  const lanes = new Map<number, Lanes | undefined>();
  let vectors: Uint8Array[] = [];
  let general: bigint[] = [];
  /** What a statement loads, if its text says what lies there: at a label, or where a register points. */
  const loaded = (statement: string): Lanes | undefined => {
    const own = /\[(.*?)\]|([\w.$]*)\((.*?)\)/.exec(statement)?.[0] ?? "";
    for (const word of own.match(/[\w.$@?]+/g) ?? []) {
      const at = general[GENERAL.indexOf(word.toLowerCase())];
      const { each, isReal = false } =
        data.find(({ name, start, end }) =>
          at === undefined ? name === word : at >= start && at < end,
        ) ?? {};
      if (each) return { size: each, isReal };
    }
    return undefined;
  };
  const cellOf = (bytes: Uint8Array, i: number): Cell => {
    const name = names[i] ?? "";
    const size = name.startsWith("y") ? 32 : 16;
    const [now, old] = [bytes.subarray(0, size), vectors[i]?.subarray(0, size)];
    const value = vector(now, lanes.get(i));
    return { name, size, ...value, before: old ? vector(old, lanes.get(i)).value : value.value };
  };
  const more = MORE_FLAGS.filter(([, used]) => used.test(mask(text, syntax).toLowerCase()));
  const shown = [...MAIN_FLAGS, ...more.map(([name]) => name)];
  /** `operands` are the numbers of the vectors that the instruction names, the source first, and `what` it makes. */
  const seen = (name = "", operands: number[] = [], what?: Lanes): Seen => {
    const now = machine.registers();
    const cells = now.vectors.map((bytes, i): Cell => {
      const old = vectors[i];
      const held = lanes.get(i);
      const isPut = old?.some((byte, k) => byte !== bytes[k]);
      // `vzeroupper` names none: what is left is what it was. One that is only read is what is made of it.
      if (
        operands.length > 0 &&
        what &&
        (isPut || (!held && !name.includes("cvt") && operands.includes(i)))
      )
        lanes.set(i, what);
      else if (isPut && operands.length > 0) lanes.set(i, undefined);
      const cell = cellOf(bytes, i);
      // Whole numbers that became others say what they were as whole numbers.
      return isPut && old && held && held.isReal !== what?.isReal
        ? { ...cell, before: vector(old.subarray(0, cell.size), held).value }
        : cell;
    });
    vectors = now.vectors;
    general = now.general;
    const old: Group = {
      title: "x87 stack",
      layout: "stack",
      cells: now.stack.map((value, i) => ({ value: decimal(value), note: `st${i}` })),
    };
    return {
      registers: [
        ...now.general.map((bits, i) => ({
          name: GENERAL[i] ?? "",
          ...number(bits, 64, leads(bits)),
        })),
        flags(
          FLAGS.flatMap(([flag, bit]) => ((now.flags >> bit) & 1 ? [flag] : [])),
          shown,
        ),
      ],
      others: [{ title: "Vectors", cells }, old],
      sp: Number(now.general[SP]),
    };
  };

  let steps: Steps | undefined;
  let at = machine.ip;
  let count = machine.count;
  let printed: Printed[] = [];
  let stores: Store[] = [];
  /** Notes the instruction that ran last. */
  const note = (hasEnded: boolean) => {
    stores.push(...machine.stored());
    // One that repeats itself may not be over.
    if (!hasEnded && machine.count === count) return;
    const next = machine.ip;
    const range = code.get(at);
    if (range && steps) {
      const isReaders = range.start.line >= firstLine;
      const statement = (lines[range.start.line] ?? "")
        .slice(range.start.character, range.end.character)
        .replace(/^\s*[\w.$@?]+:\s*(?=\S)/, "");
      const name = /^(?:(?:rep\w*|lock)\s+)?(\w+)/i.exec(statement)?.[1]?.toLowerCase() ?? "";
      const operands = Array.from(statement.matchAll(/\b[xy]mm(\d+)/gi), ([, i]) => Number(i));
      // AT&T's syntax has the source first already.
      if (!statement.includes("%")) operands.reverse();
      const isLoad = stores.length === 0 && /[[(]/.test(statement);
      const what = lanesOf(
        name,
        // What stood in the only vector says nothing of what is loaded into it.
        isLoad && operands.length === 1 && COPY.test(name) ? [] : operands.map((i) => lanes.get(i)),
        isLoad ? loaded(statement) : undefined,
      );
      const isReal = /^fstp?[slt]?$/.test(name);
      const isJump = next !== following.get(at) && code.has(next);
      const source = /^(?:push|mov)/.test(name) ? stored(statement) : undefined;
      const from = source && `${SAVED.has(source) ? "saved" : "from"} ${source}`;
      const back = following.get(at);
      const words: string[] = statement.toLowerCase().match(/[a-z]\w*/g) ?? [];
      steps.add(
        {
          title: `${isReaders ? "" : `${line(at)}: `}${statement}${part(at)}`,
          ...(isReaders ? { range } : {}),
          stores: stores.map((store) => ({
            ...store,
            ...(operands.length > 0 && what
              ? { each: what.size, isReal: what.isReal }
              : { isReal, from: name === "enter" ? "saved rbp" : from }),
          })),
          printed,
          next: isJump && !hasEnded ? line(next) : undefined,
          pc: next,
          call:
            /^callq?$/.test(name) && back !== undefined
              ? { name: labelAt(program, next) ?? hex(next), back }
              : undefined,
          uses: GENERAL.filter((_, i) => NAMES[i]?.some((one) => words.includes(one))),
          spoils: name === "syscall" ? SPOILS : [],
        },
        seen(name, operands, what),
      );
    }
    at = next;
    count = machine.count;
    printed = [];
    stores = [];
  };
  const outcome = await execute(
    machine,
    { ...io, print: (stream, text) => printed.push({ stream, text }) },
    () => {
      note(false);
      // What calls `main` is not the reader's.
      if (code.has(at))
        steps ??= new Steps(
          {
            word: 8,
            top,
            bottom,
            read: (address, size) => machine.read(address, size),
            initial(address, size) {
              const bytes = new Uint8Array(size);
              for (const { start, size: length, at: offset } of sections) {
                const from = Math.max(start, address);
                const to = Math.min(start + length, address + size);
                if (offset !== undefined && from < to)
                  bytes.set(
                    file.subarray(offset + from - start, offset + to - start),
                    from - address,
                  );
              }
              return bytes;
            },
            label,
            leads,
            data,
          },
          seen(),
          { entry: at, name: labelAt(program, at) ?? "" },
        );
      return !steps?.full;
    },
  );
  if (outcome.by !== "stopped") note(true);
  return { steps, outcome };
}
