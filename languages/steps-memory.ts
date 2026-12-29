/**
 * The memory outside the stack, as the steps of an assembly program (steps.ts) show it. The data at a label is a row
 * of numbers or characters, whose size its directive says. What the program writes elsewhere is a place for each
 * number, the last sixteen of them.
 *
 * How a row is best shown is known once the program has run: whether a buffer holds a text, whether a register walks
 * along it. So this notes what each step wrote, and gives the cells of all steps at the end.
 */
import {
  bitsOf,
  type Cell,
  character,
  hex,
  isText,
  number,
  type Place,
  quoted,
  real,
  short,
  type Value,
  values,
} from "./steps-values.ts";

/** Bytes that a step wrote. */
export interface Store {
  address: number;
  size: number;
  /** How many of them were written at once, if not all. */
  each?: number;
  /** Whether they are a floating-point number. */
  isReal?: boolean;
  /** Where the number came from, in words: `from rdi`. */
  from?: string | undefined;
}

/** How the steps look at a machine's memory. */
export interface Look {
  /** The bytes of a place on the stack. */
  word: 4 | 8;
  /** Where the stack starts, and the lowest address it may reach. */
  top: number;
  bottom: number;
  read(address: number, size: number): Uint8Array;
  /** What stood there before the program ran, as bytes of the caller's own. */
  initial(address: number, size: number): Uint8Array;
  /** The label at an address or before it, as `name+4`; empty for none. */
  label(address: number): string;
  /** Where a number that stands at `at` leads, if it is an address of the program's code, data or stack. */
  leads(number: bigint, at: number): Place | undefined;
  /** The program's data, cut at its labels. */
  data: readonly Data[];
}

/** What a program's text says of the data at a label. */
interface Said {
  /** The bytes of one number; none for room of which nothing says what it is for, such as `.space 40`. */
  each?: number;
  /** How many numbers there are, if they can be counted. */
  count?: number | undefined;
  isReal?: boolean;
  isText?: boolean;
  /** Room that starts as zeros. */
  isRoom?: boolean;
}

/** The data from one label to the next. */
export interface Data extends Said {
  name: string;
  start: number;
  end: number;
}

const PAGE = 4096;
/** The most numbers and characters of a row, and the most places beside the rows. */
const MAX_ROW = 32;
const MAX_PLACES = 16;
/** Larger data is not looked at as a row. */
const MAX_DATA = 4096;

/** The bytes of one number, by the directives of all the assemblers. `.word` is not the same in all. */
const EACH = new Map(
  Object.entries({
    1: "byte ascii asciz asciiz string db",
    2: "half hword short value 2byte dw resw",
    4: "long int 4byte float single dd resd",
    8: "quad dword xword 8byte double dq resq",
  }).flatMap(([size, names]) => names.split(" ").map((name) => [name, Number(size)] as const)),
);
const ROOM = /^(?:resb|space|skip|zero|fill)$/;
const COMMENT = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\/\*[\s\S]*?\*\/|(?:[;#]|\/\/).*/g;
const LABEL = /^([\w.$@?]+):\s*/;
const STATEMENT = /^(?:times\s+(\S+)\s+)?\.?(\w+)\s*(.*)$/i;
/** NASM's data after a name without a colon. */
const NAMED = /^([\w.$@?]+)\s+(?=(?:times\s+\S+\s+)?(?:d[bwdq]|res[bwdq])\s)/i;
/** What says nothing of the data that follows. */
const ASIDE = /^(?:p2|b)?align[bwl]?$|^(?:globa?l|type|size|set|equ|local|hidden|weak)$/;

/** Reads what the data at each label is. `word` is what `.word` makes. */
function said(text: string, word: 2 | 4): Map<string, Said> {
  const found = new Map<string, Said>();
  /** The labels whose data goes on, and whether some of it was there already. */
  let labels: Said[] = [];
  let hasData = false;
  let isRepeated = false;
  const begin = (name: string) => {
    if (hasData) labels = [];
    hasData = false;
    const own: Said = { count: 0 };
    labels.push(own);
    found.set(name, own);
  };
  const plain = text.replace(COMMENT, (part) => (/^["']/.test(part) ? part : " "));
  for (const line of plain.split("\n")) {
    let rest = line.trim();
    for (const name of [LABEL, LABEL, NAMED]) {
      const own = name.exec(rest);
      if (!own?.[1]) continue;
      begin(own[1]);
      rest = rest.slice(own[0].length);
    }
    const [, times = "1", directive = "", list = ""] = STATEMENT.exec(rest) ?? [];
    const name = directive.toLowerCase();
    if (!name || ASIDE.test(name)) continue;
    if (/^(?:rept|irpc?|endr)$/.test(name)) isRepeated = name !== "endr";
    const isRoom = ROOM.test(name);
    const each = name === "word" ? word : EACH.get(name);
    if (!each && !isRoom) {
      labels = [];
      continue;
    }
    hasData = true;
    const isReserved = name.startsWith("res");
    const isText = /["]|^asci|^string|^'[^']{2,}'/.test(name + list) || /'[^'\\]{2,}'/.test(list);
    // `0:8` is eight times 0 in RARS and MARS.
    const count = isReserved ? Number(list) : Number(times) * list.split(",").length;
    const isCounted = !isRepeated && !isText && !isRoom && !list.includes(":");
    for (const own of labels) {
      own.isRoom = own.isRoom !== false && (isRoom || isReserved);
      own.count = isCounted && own.count !== undefined && count > 0 ? own.count + count : undefined;
      if (!each) continue;
      // Numbers of two sizes at one label are none of one row.
      own.each = own.each === undefined || own.each === each ? each : Number.NaN;
      if (isText) own.isText = true;
      if (/^(?:float|single|double)$/.test(name) || /(?:^|[\s,])-?\d+\.\d/.test(list))
        own.isReal = true;
    }
  }
  return found;
}

/** Cuts a program's data at its labels. `areas` are where it lies. */
export function dataOf(
  text: string,
  word: 2 | 4,
  labels: Iterable<readonly [name: string, address: number, ...unknown[]]>,
  areas: Iterable<{ start: number; end: number }>,
): Data[] {
  const all = [...labels];
  const known = said(text, word);
  return [...areas].flatMap(({ start, end }) => {
    const names = new Map([[start, ""]]);
    // Of two labels at one place the one with the directive.
    for (const [name, at] of all)
      if (at >= start && at < end && (known.has(name) || !names.get(at))) names.set(at, name);
    const starts = [...names].sort(([a], [b]) => a - b);
    return starts.map(([at, name], i): Data => {
      // Of data without a label that part is shown which the program writes.
      const own = known.get(name) ?? { isRoom: name === "" };
      const next = starts[i + 1]?.[0] ?? end;
      const counted = at + (own.each ?? 0) * (own.count ?? 0);
      return { ...own, name, start: at, end: counted > at ? Math.min(counted, next) : next };
    });
  });
}

/** Memory that is written again, step by step. */
class Memory {
  readonly #initial: Look["initial"];
  readonly #pages = new Map<number, Uint8Array>();

  constructor(initial: Look["initial"]) {
    this.#initial = initial;
  }

  /** Gives `use` these bytes, page by page, and where each part is among them. */
  #parts(address: number, size: number, use: (part: Uint8Array, at: number) => void) {
    for (let at = 0; at < size; ) {
      const from = (address + at) % PAGE;
      const start = address + at - from;
      let page = this.#pages.get(start);
      if (!page) {
        page = this.#initial(start, PAGE);
        this.#pages.set(start, page);
      }
      use(page.subarray(from, from + size - at), at);
      at += PAGE - from;
    }
  }

  read(address: number, size: number): Uint8Array {
    const bytes = new Uint8Array(size);
    this.#parts(address, size, (part, at) => bytes.set(part, at));
    return bytes;
  }

  write(address: number, bytes: Uint8Array) {
    this.#parts(address, bytes.length, (part, at) =>
      part.set(bytes.subarray(at, at + part.length)),
    );
  }
}

/** How the program used the data at a label. */
interface Use {
  data: Data;
  isShown: boolean;
  /** Whether an address inside of it was in a register, or a single byte was written. */
  isWalked: boolean;
  /** What was written, from the lowest address to the highest. */
  from: number;
  to: number;
  sizes: Set<number>;
  reals: Set<number>;
  /** Whether a number was written that is no floating-point one, or that may be none. */
  hasWhole: boolean;
  isText: boolean;
}

/** How a row is shown. */
interface Row {
  name: string;
  start: number;
  each: number;
  count: number;
  /** As numbers, as characters, or as one text. */
  as: "numbers" | "characters" | "text";
  isReal(at: number): boolean;
}

/** What a step wrote, with the bytes. */
interface Written {
  stores: (Store & { bytes: Uint8Array })[];
  /** Where the stack lies after it. */
  stack: { from: number; to: number };
}

/** The memory after a step. Its numbers have a `size`. */
export interface Shown {
  cells: Cell[];
  /** The cell that has an address, by its name. */
  find(address: number): { name: string; index?: number } | undefined;
}

/** What stands at `at`. */
export function valueAt(look: Look, at: number, bytes: Uint8Array, isReal = false): Value {
  const bits = bitsOf(bytes);
  if (isReal) return { value: real(bits, 8 * bytes.length) };
  const place = bytes.length === look.word ? look.leads(bits, at) : undefined;
  const shown = number(bits, 8 * bytes.length, place);
  const [byte = 0] = bytes;
  return bytes.length === 1 && byte > 0 && isText(bytes)
    ? { ...shown, note: byte === 32 ? "' '" : character(byte) }
    : shown;
}

export class MemoryWatch {
  readonly #look: Look;
  readonly #uses: Use[];
  readonly #steps: Written[] = [];

  constructor(look: Look) {
    this.#look = look;
    this.#uses = look.data.map((data) => ({
      data,
      isShown: false,
      isWalked: false,
      from: Number.POSITIVE_INFINITY,
      to: 0,
      sizes: new Set(),
      reals: new Set(),
      hasWhole: false,
      isText: true,
    }));
  }

  /** Whether there is anything to show: the program wrote outside the stack, or used data that is a row. */
  get isUsed(): boolean {
    return this.#rows().length > 0 || this.#steps.some(({ stores }) => stores.length > 0);
  }

  #rows(): Row[] {
    return this.#uses.flatMap((use) => (use.isShown ? (this.#row(use) ?? []) : []));
  }

  /** Notes a step: what it wrote, the words of its statement, and the addresses that the registers hold. */
  add(
    stores: readonly Store[],
    stack: Written["stack"],
    words: ReadonlySet<string>,
    addresses: ReadonlySet<number>,
  ) {
    const own = stores.flatMap((store) =>
      store.address >= stack.from && store.address < stack.to
        ? []
        : [{ ...store, bytes: this.#look.read(store.address, store.size) }],
    );
    this.#steps.push({ stores: own, stack });
    for (const use of this.#uses) {
      const { name, start, end } = use.data;
      if (name && words.has(name.toLowerCase())) use.isShown = true;
      for (const address of addresses)
        if (address >= start && address < end) {
          use.isShown = true;
          use.isWalked ||= address > start;
        }
      for (const { address, size, each = size, isReal = false, bytes } of own) {
        if (address >= end || address + size <= start) continue;
        use.isShown = true;
        use.isWalked ||= size === 1;
        use.from = Math.min(use.from, address);
        use.to = Math.max(use.to, address + size);
        // A vector of which nothing is known.
        const part = each > 10 ? 8 : each;
        use.sizes.add(part);
        if (isReal) for (let at = 0; at < size; at += part) use.reals.add(address + at);
        else use.hasWhole = true;
        use.isText &&= part === 1 && isText(bytes);
      }
    }
  }

  /** How the data at a label is shown, if it is a row. */
  #row({
    data,
    from,
    to,
    sizes,
    reals,
    hasWhole,
    isWalked,
    isText: isWritten,
  }: Use): Row | undefined {
    const { name, isRoom, end } = data;
    if (Number.isNaN(data.each) || end - data.start > MAX_DATA) return undefined;
    const least = Math.min(...sizes);
    const each = data.each ?? least;
    // A part of a number, or numbers of two sizes in room for any: what was written says more.
    if (least < each || (!data.each && sizes.size !== 1)) return undefined;
    if (isRoom && to === 0) return undefined;
    // Of room the part that the program wrote.
    const start = isRoom ? Math.max(from, data.start) : data.start;
    let count = Math.floor(((isRoom ? Math.min(to, end) : end) - start) / each);
    if ((start - data.start) % each !== 0 || count < 1) return undefined;
    const label = this.#look.label(start) || name;
    const row = { name: `${hex(start)} ${short(label)}`.trim(), start, each, count };
    if (each === 1 && (data.isText || (isRoom && isWritten))) {
      const bytes = this.#look.read(start, count);
      const old = this.#look.initial(start, count);
      const last = bytes.findLastIndex((byte, i) => byte !== 0 || old[i] !== 0);
      // Zeros after the end are what aligns the next data.
      count = Math.min(count, Math.max(last + 2, to - start, 1));
      const isPlain = isText(bytes.subarray(0, count));
      return isPlain && isWalked && count <= MAX_ROW
        ? { ...row, count, as: "characters", isReal: () => false }
        : { ...row, count, as: "text", isReal: () => false };
    }
    if (count > MAX_ROW) return undefined;
    const isReal = data.isReal || (reals.size > 0 && !hasWhole);
    return { ...row, as: "numbers", isReal: (at) => isReal || reals.has(at) };
  }

  #value({ start, each, count, as, isReal }: Row, bytes: Uint8Array): Value {
    if (as === "text") return { value: quoted(bytes) };
    if (count === 1) return valueAt(this.#look, start, bytes, isReal(start));
    if (as === "characters") return values(Array.from(bytes, character));
    return values(
      Array.from({ length: count }, (_, i) => {
        const at = start + i * each;
        const own = valueAt(this.#look, at, bytes.subarray(i * each, (i + 1) * each), isReal(at));
        // An address by its label, which has no spaces.
        return (own.address !== undefined && own.note) || own.value;
      }),
    );
  }

  /** The memory after each step. */
  *shown(): Generator<Shown> {
    const { label } = this.#look;
    const memory = new Memory(this.#look.initial);
    const rows = this.#rows();
    const endOf = ({ start, each, count }: Row) => start + each * count;
    const rowAt = (at: number) => rows.find((row) => at >= row.start && at < endOf(row));
    const read = (row: Row) => this.#value(row, memory.read(row.start, endOf(row) - row.start));
    const now = new Map(rows.map((row) => [row, read(row)]));
    /** The places beside the rows, by address, the newest last. */
    const places = new Map<number, Required<Pick<Store, "size" | "isReal">>>();
    const placeName = (at: number) => `${hex(at)} ${short(label(at))}`.trim();
    const placeValue = (at: number, { size, isReal }: { size: number; isReal: boolean }) =>
      valueAt(this.#look, at, memory.read(at, size), isReal);
    let hasOlder = false;
    for (const { stores, stack } of this.#steps) {
      const inStack = (at: number) => at >= stack.from && at < stack.to;
      const before = new Map<number, string>();
      const changed = new Map<Row, string>();
      for (const { address, size, each = size, isReal = false } of stores) {
        for (const row of rows)
          if (address < endOf(row) && address + size > row.start)
            changed.set(row, now.get(row)?.value ?? "");
        // A vector is shown as numbers of 8 bytes, a number of 80 bits as one.
        const part = each > 10 ? 8 : each;
        const own: number[] = [];
        for (let i = Math.floor(size / part) - 1; i >= 0 && own.length <= MAX_PLACES; i--) {
          const at = address + i * part;
          if (!inStack(at) && !rowAt(at)) own.unshift(at);
        }
        hasOlder ||= own.length > MAX_PLACES;
        for (let at of own.slice(-MAX_PLACES)) {
          // A part of a larger place changes that one.
          for (let start = at - 9; start < at; start++)
            if (start + (places.get(start)?.size ?? 0) >= at + part) at = start;
          const old = places.get(at);
          const place = old && old.size > part ? old : { size: part, isReal };
          for (let inner = at; inner < at + place.size; inner++) places.delete(inner);
          places.set(at, place);
          if (!before.has(at)) before.set(at, placeValue(at, place).value);
        }
      }
      for (const { address, bytes } of stores) memory.write(address, bytes);
      for (const row of changed.keys()) now.set(row, read(row));
      // What a function wrote below the stack is a part of it once the stack grows.
      for (const at of places.keys()) if (inStack(at)) places.delete(at);
      for (const at of places.keys()) {
        if (places.size <= MAX_PLACES) break;
        places.delete(at);
        hasOlder = true;
      }
      const shown = [...places].sort(([a], [b]) => a - b);
      const cells = [
        ...rows.map((row): Cell => {
          const was = changed.get(row);
          return {
            name: row.name,
            value: "",
            ...now.get(row),
            ...(row.as === "numbers" ? { size: row.each * row.count } : {}),
            ...(was === undefined ? {} : { was }),
          };
        }),
        ...shown.map(([at, place]): Cell => {
          const was = before.get(at);
          return {
            name: placeName(at),
            ...placeValue(at, place),
            size: place.size,
            ...(was === undefined ? {} : { was }),
          };
        }),
        ...(hasOlder ? [{ value: "…", note: "written earlier" }] : []),
      ];
      yield {
        cells: cells.length > 0 ? cells : [{ value: "nothing written yet" }],
        find(address) {
          const row = rowAt(address);
          if (row)
            return {
              name: row.name,
              ...(row.count > 1 && row.as !== "text"
                ? { index: Math.floor((address - row.start) / row.each) }
                : {}),
            };
          const place = shown.find(([at, { size }]) => address >= at && address < at + size);
          return place && { name: placeName(place[0]) };
        },
      };
    }
  }
}
