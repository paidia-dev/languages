/** What a program wrote to its memory: noted while it runs, read at its end, a table when asked for. */
import type { Item } from "@paidia/protocol";
import { type Cell, double, hex, single } from "./dialect.ts";
import type { Ran } from "./program.ts";
import type { Program } from "./simulator.ts";

/** The data, the heap and the stack, and in MIPS `.kdata`. */
const FROM = 0x10000000;
const TO = 0x7ffffffc;
const KERNEL_FROM = 0x90000000;
const KERNEL_TO = 0xfffefffc;
export const HEAP = 0x10040000;
const STACK = 0x70000000;

const PAGE = 1024;
const MAX_ROWS = 256;
/** The most characters of a text in one row. */
const MAX_TEXT = 16;

/** Set in a mark of `Written` if the store was one of a floating-point number. */
export const FLOAT = 16;
export const SIZE = 15;

/** The instructions whose stores need a look at the instruction: the observer says only 4 bytes. */
function mark(statement: string): number {
  const name = /^\S+/.exec(statement)?.[0] ?? "";
  if (/^(fsw|swc1)$/.test(name)) return 4 | FLOAT;
  if (/^(fsd|sdc1)$/.test(name)) return 8 | FLOAT;
  return /^(sd|sc\.d|amo\w+\.d)$/.test(name) ? 8 : 0;
}

/** Hears of a store: its address, and its size with `FLOAT` for a floating-point number. */
export type Stored = (address: number, mark: number) => void;

/**
 * The places a program writes, each with the size of its store. No two overlap: a store that lies in a
 * larger one changes what stands there, not its size.
 */
export class Written {
  private readonly pages = new Map<number, Uint8Array>();

  /** Call it once `program` is assembled. `stored` hears of each store. */
  constructor(program: Program, stored: Stored = () => {}) {
    const marks = new Map<number, number>();
    for (const { address, assemblyStatement } of Array.from(program.getCompiledStatements())) {
      const found = mark(assemblyStatement);
      if (found) marks.set(address, found);
    }
    const markAt = (address: number) =>
      this.pages.get(Math.floor(address / PAGE))?.[address % PAGE] ?? 0;
    const put = (address: number, mark: number) => {
      const number = Math.floor(address / PAGE);
      let page = this.pages.get(number);
      if (!page) {
        page = new Uint8Array(PAGE);
        this.pages.set(number, page);
      }
      page[address % PAGE] = mark;
    };
    const note = (address: number, size: number) => {
      stored(address, size);
      if (markAt(address) === size) return;
      const end = address + (size & SIZE);
      // The older store that begins here, or before and reaches in.
      let from = address;
      while (from > address - 8 && !markAt(from)) from--;
      const old = markAt(from) & SIZE;
      if (old > (size & SIZE) && from + old >= end) return;
      // Of one that this store covers in part, the other bytes stay, each by itself.
      if (from + old > address) for (let i = from; i < address; i++) put(i, 1);
      let covered = end;
      for (let i = address; i < end; i++) {
        const mark = markAt(i);
        covered = Math.max(covered, i + (mark & SIZE));
        if (mark) put(i, 0);
      }
      for (let i = end; i < covered; i++) put(i, 1);
      put(address, size);
    };
    // Of an instruction that stores 8 bytes, the half that came first.
    let half = -1;
    const seen =
      marks.size === 0
        ? note
        : (address: number, size: number) => {
            // It has gone on by one.
            const found = marks.get(program.programCounter - 4);
            if (found === undefined) return note(address, size);
            if ((found & SIZE) === 4) return note(address, found);
            if (half < 0) half = address;
            else {
              note(Math.min(half, address), found);
              half = -1;
            }
          };
    // An earlier program's are still there.
    program.removeMemoryObservers();
    program.addMemoryWriteObserver(FROM, TO, seen);
    program.addMemoryWriteObserver(KERNEL_FROM, KERNEL_TO, (address, size) =>
      seen(address >>> 0, size),
    );
  }

  /** By address. */
  *places(): Generator<[address: number, mark: number]> {
    for (const [number, page] of [...this.pages].sort(([a], [b]) => a - b))
      for (let at = 0; at < PAGE; at++) {
        const mark = page[at];
        if (mark) yield [number * PAGE + at, mark];
      }
  }

  /** Reads what stands at these places now, and gives what looks it up. */
  read(program: Program): (address: number, size: number) => Uint8Array {
    const pages = new Map(
      Array.from(this.pages, ([number, page]) => {
        const first = page.findIndex((mark) => mark > 0);
        const last = page.findLastIndex((mark) => mark > 0);
        const length = last + ((page[last] ?? 0) & SIZE) - first;
        const bytes = program.readMemoryBytes(number * PAGE + first, length);
        return [number, { first, bytes: Uint8Array.from(bytes) }];
      }),
    );
    return (address, size) => {
      const { first, bytes } = pages.get(Math.floor(address / PAGE)) as {
        first: number;
        bytes: Uint8Array;
      };
      const at = (address % PAGE) - first;
      return bytes.slice(at, at + size);
    };
  }
}

/** Whether a label is a compiler's own. */
const isMade = (label: string) => /^(\.L|\$)/.test(label);

/** Names an address by the label at or before it, among those of the data or of the code. */
export function names(program: Program, code = false): (address: number) => string {
  const values = program.getSymbolValues();
  const labels = Array.from(program.getSymbolNames(), (name, i) => ({
    name,
    address: (values[4 * i] ?? 0) >>> 0,
    data: values[4 * i + 1] === 1,
  }))
    .filter(({ data }) => data !== code)
    // Of two at one place the reader's own: a compiler writes `.LFE0` before the next function.
    .sort((a, b) => b.address - a.address || Number(isMade(a.name)) - Number(isMade(b.name)));
  return (address) => {
    if (!code && address < KERNEL_FROM) {
      if (address >= STACK) return "stack";
      if (address >= HEAP) return "heap";
    }
    const label = labels.find((one) => one.address <= address);
    if (!label) return "";
    return label.address === address ? label.name : `${label.name}+${address - label.address}`;
  };
}

/** The bytes of a store, as `mark` says: in hexadecimal, and their value. */
export function cells(bytes: Uint8Array, mark: number): [digits: string, value: Cell] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const size = mark & SIZE;
  const low = size >= 4 ? view.getInt32(0, true) : 0;
  const high = size === 8 ? view.getInt32(4, true) : 0;
  const value =
    size === 8
      ? view.getBigInt64(0, true)
      : BigInt(size === 4 ? low : size === 2 ? view.getInt16(0, true) : view.getInt8(0));
  return [
    hex(BigInt.asUintN(8 * size, value), 2 * size),
    mark & FLOAT ? (size === 8 ? double(high, low) : single(low)) : whole(value),
  ];
}

/** What the program wrote, by address, as it is now. Its simulator may then get another program. */
export function memory({ program, written }: Ran): () => Item[] {
  const name = names(program);
  const read = written.read(program);
  return () => table(written, name, read);
}

function table(
  written: Written,
  name: ReturnType<typeof names>,
  read: ReturnType<Written["read"]>,
): Item[] {
  const rows: Cell[][] = [];
  let more = 0;
  /** Neighbouring bytes, which may be text. */
  let bytes: { address: number; values: number[] } | undefined;
  const add = (address: number, digits: string, value: Cell) => {
    if (rows.length < MAX_ROWS) rows.push([hex(address), name(address), digits, value]);
    else more++;
  };
  const flush = () => {
    if (!bytes) return;
    const { address, values } = bytes;
    bytes = undefined;
    if (values.length > 1)
      add(
        address,
        values.map((byte) => byte.toString(16).padStart(2, "0")).join(" "),
        JSON.stringify(String.fromCharCode(...values)).replaceAll("\\u0000", "\\0"),
      );
    else for (const byte of values) add(address, hex(byte, 2), (byte << 24) >> 24);
  };
  for (const [address, mark] of written.places()) {
    const size = mark & SIZE;
    const now = read(address, size);
    const [byte = 0] = now;
    if (size === 1 && ((byte >= 32 && byte < 127) || byte === 10 || byte === 0)) {
      if (!bytes || bytes.address + bytes.values.length !== address) flush();
      bytes ??= { address, values: [] };
      bytes.values.push(byte);
      if (bytes.values.length === MAX_TEXT) flush();
      continue;
    }
    flush();
    add(address, ...cells(now, mark));
  }
  flush();
  if (rows.length === 0)
    return [{ kind: "text/plain", data: "The program wrote nothing to the memory." }];
  return [
    {
      kind: "application/vnd.playground.table+json",
      data: { columns: ["Address", "Place", "Hexadecimal", "Value"], rows },
    },
    ...(more > 0 ? [{ kind: "text/plain", data: `and ${more} more places` }] : []),
  ];
}

/** A number if JSON carries it whole, else its digits. */
export const whole = (value: bigint): Cell =>
  Number.isSafeInteger(Number(value)) ? Number(value) : String(value);
