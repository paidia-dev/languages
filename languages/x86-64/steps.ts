/** Watches a program's steps (../steps.ts) in the machine. */
import type { StateCell, StateGroup } from "@paidia/protocol";
import {
  decimal,
  flags,
  hex,
  number,
  type Place,
  type Printed,
  parts,
  real,
  type Seen,
  type Store,
  Steps,
} from "../steps.ts";
import { type Console, execute, type Outcome } from "./execute.ts";
import { labelAt } from "./faults.ts";
import { STARTUP } from "./link.ts";
import { GENERAL, type Machine } from "./machine.ts";
import type { Program } from "./program.ts";
import { FLAGS } from "./show.ts";

const SP = GENERAL.indexOf("rsp");
/** How large Linux makes the stack. */
const STACK_SIZE = 8 << 20;

/** What a vector holds: numbers of `size` bytes. */
interface Lanes {
  size: number;
  isReal: boolean;
  /** One number, and what is above it is of no use. */
  isOne?: boolean;
}

const SIZES: Record<string, number> = { b: 1, w: 2, d: 4, q: 8 };

/** What an instruction puts into a vector or stores of one, by its name and what its operands hold. */
function lanesOf(name: string, operands: (Lanes | undefined)[]): Lanes | undefined {
  const [, whole = ""] = /^v?p(?!and)\w*([bwdq])$/.exec(name) ?? [];
  if (whole) return { size: SIZES[whole] ?? 1, isReal: false };
  if (/^v?cvtt?p[sd]2dq$/.test(name)) return { size: 4, isReal: false };
  const held = operands.find(Boolean);
  // `movaps` and its like copy any vector.
  if (held && /^v?(mov([au]p|dq|[dq]$|nt)|p|x?or|andn?)/.test(name)) return held;
  const [, count, precision] = /([sp])([sd])[lq]?$/.exec(name) ?? [];
  if (!precision) return held;
  return { size: precision === "d" ? 8 : 4, isReal: true, isOne: count === "s" };
}

/** A vector's numbers, the lowest first; its bits where nothing says what it holds. */
function vector(bytes: Uint8Array, lanes: Lanes | undefined): string {
  const bits = bytes.reduceRight((all, byte) => (all << 8n) | BigInt(byte), 0n);
  if (bits === 0n) return "0";
  if (!lanes) return hex(bits, bits >> 64n ? 2 * bytes.length : 16);
  const width = 8 * lanes.size;
  const isOne = lanes.isOne && bits >> BigInt(width) === 0n;
  return Array.from({ length: isOne ? 1 : bytes.length / lanes.size }, (_, i) => {
    const own = BigInt.asUintN(width, bits >> BigInt(width * i));
    return lanes.isReal ? real(own, width) : number(own, width).value;
  }).join(" ");
}

/** Runs the program an instruction at a time, to its end or until there are steps enough. */
export async function watch(
  { machine, program, text }: { machine: Machine; program: Program; text: string },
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
    if (section?.name === STARTUP) return { name: "after main" };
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
  const lanes = new Map<string, Lanes | undefined>();
  let vectors: Uint8Array[] = [];
  const seen = (name = "", operands: string[] = []): Seen => {
    const now = machine.registers();
    const put = lanesOf(
      name,
      operands.map((one) => lanes.get(one)),
    );
    const cells = now.vectors.map((bytes, i): StateCell => {
      const own = names[i] ?? "";
      // `vzeroupper` names none: what is left is what it was.
      const isPut = operands.length > 0 && vectors[i]?.some((byte, k) => byte !== bytes[k]);
      if (isPut) lanes.set(own, put);
      return {
        name: own,
        value: vector(own.startsWith("y") ? bytes : bytes.subarray(0, 16), lanes.get(own)),
      };
    });
    vectors = now.vectors;
    const old: StateGroup = {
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
        flags(FLAGS.flatMap(([flag, bit]) => ((now.flags >> bit) & 1 ? [flag] : []))),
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
      const operands = statement.toLowerCase().match(/\b[xy]mm\d+/g) ?? [];
      const what = lanesOf(
        name,
        operands.map((one) => lanes.get(one)),
      );
      const isReal = /^fstp?[slt]?$/.test(name);
      const isJump = next !== following.get(at) && code.has(next);
      steps.add(
        {
          title: `${isReaders ? "" : `${line(at)}: `}${statement}${part(at)}`,
          ...(isReaders ? { range } : {}),
          stores: stores.map((store) =>
            operands.length > 0 && what
              ? { ...store, each: what.size, isReal: what.isReal }
              : { ...store, isReal },
          ),
          printed,
          next: isJump && !hasEnded ? line(next) : undefined,
        },
        seen(name, operands),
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
          },
          seen(),
        );
      return !steps?.full;
    },
  );
  if (outcome.by !== "stopped") note(true);
  return { steps, outcome };
}
