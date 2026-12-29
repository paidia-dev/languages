/**
 * The steps of an assembly program as a trace (the framework's D198), for ARM, RISC-V, MIPS and x86-64. Each has its
 * statement and the whole state of the machine after it (the framework's D256): the registers, the stack and the
 * places in the memory that the program wrote. What the step changed says what it was. What the program printed, and
 * where it went on, stand below.
 *
 * A machine's own part is a `Look` at its memory and, for each step, its registers as cells, made by `number`.
 * The first `MAX_TRACE_STEPS` steps are kept, and no more are run.
 */
import {
  type Item,
  MAX_TRACE_STEPS,
  type Range,
  STATE_KIND,
  type State,
  type StateCell,
  type StateGroup,
} from "@paidia/protocol";
import { stateChanges, type TraceStep, traceItem } from "@paidia/worker";

export interface Printed {
  stream: "stdout" | "stderr";
  text: string;
}

/** Bytes that a step wrote. */
export interface Store {
  address: number;
  size: number;
  /** How many of them were written at once, if not all. */
  each?: number;
  /** Whether they are a floating-point number. */
  isReal?: boolean;
}

/** What lies at an address. */
export interface Place {
  /** The label there or before it: `fact+15`. */
  name?: string | undefined;
  /** The statement there. */
  range?: Range | undefined;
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
}

/** A machine between two instructions. */
export interface Seen {
  registers: StateCell[];
  /** Other groups, such as the vectors: of their cells those are shown that the run uses. */
  others?: StateGroup[];
  /** The stack pointer. */
  sp: number;
}

export interface Step {
  /** Its statement, as the program has it. */
  title: string;
  /** Where that is, in the reader's code. */
  range?: Range | undefined;
  stores?: readonly Store[];
  printed?: readonly Printed[];
  /** Where the program goes on, if that is not the next instruction. */
  next?: string | undefined;
}

const MAX_TITLE = 100;
/** The characters of a label. */
const MAX_LABEL = 100;
/** The places that are shown of the stack, and of the memory. */
const MAX_PLACES = 16;
/** Those of the stack that are compared: one that comes back into view after a return is not new. */
const MAX_COMPARED = 64;
/** The characters that are shown of what a step prints. */
const MAX_PRINTED = 1000;
const PAGE = 4096;

/** A name in a statement: `%xmm0` and `$f0` are found without their sign. */
const NAME = /\b[a-z]\w*/g;

const REGISTERS = "Registers";
const STACK = "Stack";
const MEMORY = "Memory";

export const hex = (value: bigint | number, digits = 1) =>
  `0x${value.toString(16).padStart(digits, "0")}`;

/** A floating-point number: a point tells it from a whole one. */
export function decimal(value: number): string {
  const isWhole = Number.isInteger(value) && Math.abs(value) < 1e15;
  return `${Object.is(value, -0) ? "-0" : value}${isWhole ? ".0" : ""}`;
}

/** The bits of a floating-point number, in the fewest digits that name it. A width of 80 is that of x86's old unit. */
export function real(bits: bigint, width: number): string {
  const view = new DataView(new ArrayBuffer(8));
  view.setBigUint64(0, BigInt.asUintN(64, bits));
  let value = view.getFloat64(0);
  if (width === 32) {
    const single = view.getFloat32(4);
    value = single;
    // Nine digits name each.
    for (let digits = 1; single !== 0 && digits < 10; digits++) {
      value = Number(single.toPrecision(digits));
      if (Math.fround(value) === single) break;
    }
  } else if (width === 80) {
    const top = Number(BigInt.asUintN(80, bits) >> 64n);
    const digits = Number(BigInt.asUintN(64, bits)) / 2 ** 63;
    value = (top >> 15 ? -digits : digits) * 2 ** ((top & 0x7fff) - 0x3fff);
  }
  return decimal(value);
}

const short = (label: string) =>
  label.length > MAX_LABEL ? `${label.slice(0, MAX_LABEL)}…` : label;

type Value = Pick<StateCell, "value" | "note" | "range">;

/** The low `width` bits of a number: with its sign, or in hexadecimal if it leads to a place. */
export function number(bits: bigint, width: number, place?: Place): Value {
  const unsigned = BigInt.asUintN(width, bits);
  if (place) {
    const { name, range } = place;
    return {
      value: hex(unsigned),
      ...(name ? { note: short(name) } : {}),
      ...(range ? { range } : {}),
    };
  }
  const value = String(BigInt.asIntN(width, bits));
  // Its bits, where the digits do not show them.
  return unsigned > 255n ? { value, note: hex(unsigned) } : { value };
}

/** The flags that are set, in one cell. */
export const flags = (set: readonly string[]): StateCell => ({
  name: "flags",
  value: set.join(" ") || "none",
});

/** The memory as it was a step ago. */
class Earlier {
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

interface Kept {
  title: string;
  range: Range | undefined;
  groups: StateGroup[];
  /** How many places the stack has. */
  depth: number;
  /** Whether the program wrote to places that are not in the group any more. */
  hasOlder: boolean;
  items: TraceStep["items"];
}

const plain = (data: string): TraceStep["items"][number] => ({ kind: "text/plain", data });

export class Steps {
  readonly #look: Look;
  readonly #earlier: Earlier;
  readonly #steps: Kept[] = [];
  /** The state after the last step, but for the memory. */
  #before: StateGroup[];
  /** The places that the program wrote outside the stack, by address, the newest last. */
  readonly #written = new Map<number, Required<Pick<Store, "size" | "isReal">>>();
  #hasOlder = false;
  /** The places of the stack that hold a floating-point number. */
  readonly #reals = new Set<number>();
  /** The groups that the run uses, and `group name` for a cell of the machine's own groups. */
  readonly #used = new Set<string>([REGISTERS]);

  /** `seen` is the machine before the first step. */
  constructor(look: Look, seen: Seen) {
    this.#look = look;
    this.#earlier = new Earlier(look.initial);
    this.#before = this.#groups(seen);
  }

  get full(): boolean {
    return this.#steps.length === MAX_TRACE_STEPS;
  }

  add({ title, range, stores = [], printed = [], next }: Step, seen: Seen) {
    const { word } = this.#look;
    for (const { address, size, isReal } of stores) {
      for (const at of this.#reals)
        if (at > address - word && at < address + size) this.#reals.delete(at);
      if (isReal && size === word) this.#reals.add(address);
    }
    const now = this.#groups(seen);
    const groups = stateChanges(now, this.#before);
    this.#before = now;
    const words = new Set(title.toLowerCase().match(NAME));
    for (const { title: group = "", cells } of groups)
      for (const { name = "", was } of cells) {
        const isNamed = name.match(NAME)?.some((word) => words.has(word));
        if (group === STACK || isNamed || was !== undefined)
          this.#used.add(group).add(`${group} ${name}`);
      }
    const memory = this.#memory(stores, seen.sp);
    if (memory.length > 0) this.#used.add(MEMORY);
    groups.push({ title: MEMORY, cells: memory });

    const items: TraceStep["items"] = [];
    for (const stream of ["stdout", "stderr"] as const) {
      const text = printed.map((one) => (one.stream === stream ? one.text : "")).join("");
      if (!text) continue;
      // In quotes: often it is a space or a line feed.
      const shown = JSON.stringify(text.slice(0, MAX_PRINTED));
      const more = text.length > MAX_PRINTED ? " and more" : "";
      items.push(plain(`Prints ${shown}${more}${stream === "stderr" ? " to the errors" : ""}.`));
    }
    if (next) items.push(plain(`Goes on at ${next}.`));
    this.#steps.push({
      title: title.slice(0, MAX_TITLE),
      range,
      groups,
      depth: this.#depth(seen.sp),
      hasOlder: this.#hasOlder,
      items,
    });
  }

  /** What is said of the program's end stands under its last step. */
  end(said: readonly Item[]) {
    const items = said.flatMap(({ kind, data }) =>
      kind === "text/x-ansi" ? [{ kind, data }] : [],
    );
    this.#steps.at(-1)?.items.push(...(items.length > 0 ? items : [plain("The program ends.")]));
  }

  /** The output; `more` if the program was not run to its end. `kinds` are those that the page shows. */
  items(more: boolean, kinds: readonly string[]): Item[] {
    const steps = this.#steps.map((step): TraceStep => {
      const state: State = { groups: step.groups.flatMap((group) => this.#shown(group, step)) };
      const items = [...step.items];
      if (kinds.includes(STATE_KIND)) items.unshift({ kind: STATE_KIND, data: state });
      else {
        // A page from before that kind.
        const text = changes(state);
        if (text || items.length === 0) items.unshift(plain(text || "Nothing changes."));
      }
      return { title: step.title, ...(step.range ? { range: step.range } : {}), items };
    });
    return steps.length === 0 ? [] : [traceItem(steps, more)];
  }

  #isStack(sp: number): boolean {
    return sp >= this.#look.bottom && sp <= this.#look.top;
  }

  /** How many places the stack has. They are counted from where it starts, also if `sp` is between two. */
  #depth(sp: number): number {
    const { word, top } = this.#look;
    return this.#isStack(sp) ? Math.ceil((top - sp) / word) : 0;
  }

  #groups({ registers, others = [], sp }: Seen): StateGroup[] {
    const { word, top } = this.#look;
    const depth = this.#depth(sp);
    const from = top - depth * word;
    const bytes = this.#look.read(from, word * Math.min(depth, MAX_COMPARED));
    const cells = Array.from({ length: Math.floor(bytes.length / word) }, (_, i): StateCell => {
      const at = from + i * word;
      const own = bytes.subarray(i * word, (i + 1) * word);
      return { name: hex(at), ...this.#value(own, at, this.#reals.has(at)) };
    });
    return [
      { title: REGISTERS, cells: registers },
      ...others,
      { title: STACK, layout: "stack", cells },
    ];
  }

  /** What stands at `at`. */
  #value(bytes: Uint8Array, at: number, isReal = false): Value {
    const bits = bytes.reduceRight((all, byte) => (all << 8n) | BigInt(byte), 0n);
    if (isReal) return { value: real(bits, 8 * bytes.length) };
    const place = bytes.length === this.#look.word ? this.#look.leads(bits, at) : undefined;
    const shown = number(bits, 8 * bytes.length, place);
    const character = bytes.length === 1 ? String.fromCharCode(Number(bits)) : "";
    return /[ -~\n]/.test(character)
      ? { ...shown, note: character === "\n" ? "'\\n'" : `'${character}'` }
      : shown;
  }

  /** The places outside the stack that were written last. This step's say what stood there before. */
  #memory(stores: readonly Store[], sp: number): StateCell[] {
    const { top, read, label } = this.#look;
    const written = this.#written;
    const inStack = (at: number) => this.#isStack(sp) && at >= sp && at < top;
    const before = new Map<number, string>();
    for (const { address, size, each = size, isReal = false } of stores) {
      // A vector is shown as numbers of 8 bytes, a number of 80 bits as one.
      const part = each > 10 ? 8 : each;
      const count = Math.floor(size / part);
      for (let i = Math.max(0, count - MAX_PLACES); i < count; i++) {
        let at = address + i * part;
        if (inStack(at)) continue;
        this.#hasOlder ||= count > MAX_PLACES;
        // A part of a larger place changes that one.
        for (let start = at - 9; start < at; start++)
          if (start + (written.get(start)?.size ?? 0) >= at + part) at = start;
        const old = written.get(at);
        const place = old && old.size > part ? old : { size: part, isReal };
        for (let inner = at; inner < at + place.size; inner++) written.delete(inner);
        written.set(at, place);
        if (!before.has(at))
          before.set(at, this.#value(this.#earlier.read(at, place.size), at, place.isReal).value);
      }
    }
    for (const { address, size } of stores) this.#earlier.write(address, read(address, size));
    // What a function without a frame wrote below the stack is a part of it once the stack grows.
    for (const at of written.keys()) if (inStack(at)) written.delete(at);
    for (const at of written.keys()) {
      if (written.size <= MAX_PLACES) break;
      written.delete(at);
      this.#hasOlder = true;
    }
    return [...written]
      .sort(([a], [b]) => a - b)
      .map(([at, { size, isReal }]) => {
        const was = before.get(at);
        return {
          name: `${hex(at)} ${short(label(at))}`.trim(),
          ...this.#value(read(at, size), at, isReal),
          ...(was === undefined ? {} : { was }),
        };
      });
  }

  /** A group as it is shown: in every step, if the run uses it, so that nothing moves. */
  #shown({ title = "", layout, cells }: StateGroup, { depth, hasOlder }: Kept): StateGroup[] {
    if (!this.#used.has(title)) return [];
    let shown = cells;
    if (title === STACK) {
      shown = cells.slice(0, MAX_PLACES);
      if (depth > MAX_PLACES) shown.push({ value: "…", note: `${depth - MAX_PLACES} more` });
    } else if (title === MEMORY) {
      if (hasOlder) shown = [...cells, { value: "…", note: "written earlier" }];
    } else if (title !== REGISTERS)
      shown = cells.filter(({ name = "" }) => this.#used.has(`${title} ${name}`));
    if (shown.length === 0) shown = [{ value: title === MEMORY ? "nothing written yet" : "empty" }];
    return [{ title, ...(layout ? { layout } : {}), cells: shown }];
  }
}

/** What a step changed, a line for each cell. */
const changes = ({ groups }: State): string =>
  groups
    .flatMap(({ cells }) => cells)
    .filter(({ was }) => was !== undefined)
    .map(({ name, value, was, note }) => {
      const now = `${name ? `${name}: ` : ""}${value}${note ? ` (${note})` : ""}`;
      return `${now}, ${was === null ? "new" : `was ${was}`}`;
    })
    .join("\n");

/** Tells the instructions of one statement apart, as ` (1/2)`: a macro may have several. By address. */
export function parts(statements: ReadonlyMap<number, unknown>): (at: number) => string {
  const together = new Map<unknown, number[]>();
  for (const [at, statement] of statements) {
    const made = together.get(statement);
    if (made) made.push(at);
    else together.set(statement, [at]);
  }
  return (at) => {
    const made = together.get(statements.get(at)) ?? [];
    return made.length > 1 ? ` (${made.indexOf(at) + 1}/${made.length})` : "";
  };
}

/** What a trace holds, for the checks. */
export interface TraceData {
  steps: TraceStep[];
  more?: boolean;
}

/** A step in one line, for the checks. Of the state only what changed. */
export const stepText = ({ title, items }: TraceStep): string =>
  [
    title,
    ...items.map(({ kind, data }) => {
      if (kind === STATE_KIND) return changes(data as State).replaceAll("\n", " | ");
      return typeof data === "string" ? data : (data as { text: string }).text;
    }),
  ]
    .filter(Boolean)
    .join(" | ");
