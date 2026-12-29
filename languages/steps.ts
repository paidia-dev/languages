/**
 * The steps of an assembly program as a trace (the framework's D198), for ARM, RISC-V, MIPS and x86-64. Each has its
 * statement and the whole state of the machine after it (the framework's D256): the registers, the stack, the data at
 * the program's labels and the other places in the memory that it wrote. What the step changed says what it was. What
 * the program printed, and where it went on, stand below.
 *
 * The state is shown as a list, and drawn as memory cells. For the drawing it says what points where, which places of
 * the stack are whose, and what the program never used.
 *
 * A machine's own part is a `Look` at its memory (steps-memory.ts) and, for each step, its registers as cells, made by
 * `number` (steps-values.ts). The first `MAX_TRACE_STEPS` steps are kept, fewer if they are long, and no more are run.
 */
import {
  type Item,
  MAX_TRACE_LENGTH,
  MAX_TRACE_STEPS,
  type Range,
  STATE_KIND,
  type State,
  type StateGroup,
} from "@paidia/protocol";
import { stateChanges, type TraceStep, traceItem } from "@paidia/worker";
import { type Look, MemoryWatch, type Shown, type Store, valueAt } from "./steps-memory.ts";
import { bitsOf, type Cell, hex, isText, number, quoted, real, values } from "./steps-values.ts";

export interface Printed {
  stream: "stdout" | "stderr";
  text: string;
}

/** Cells under a title. */
export interface Group extends Omit<StateGroup, "cells"> {
  cells: Cell[];
  /** The most places that a stack has in the run. */
  room?: number;
}

/** A machine between two instructions. */
export interface Seen {
  registers: Cell[];
  /** Other groups, such as the vectors: of their cells those are shown that the run uses. */
  others?: Group[];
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
  /** The address where it goes on. */
  pc: number;
  /** The function that it called, and the address where that comes back to. */
  call?: { name: string; back: number } | undefined;
  /** Registers that the statement names in another way than they are shown: `eax` is a part of `rax`. */
  uses?: readonly string[];
  /** Registers that it changes, though the program has nothing from it: a system call leaves something in `rcx`. */
  spoils?: readonly string[];
}

const MAX_TITLE = 100;
/** The places that are shown of the stack. */
const MAX_PLACES = 16;
/** Those of the stack that are compared: one that comes back into view after a return is not new. */
const MAX_COMPARED = 64;
/** The characters that are shown of what a step prints. */
const MAX_PRINTED = 1000;
/** So far below the stack a function without a frame keeps its values. */
const BELOW = 128;
/** The bytes of the largest number: that of x86's old unit. */
const WIDEST = 10;
/** The most characters in a place of the stack. */
const MAX_CHARACTERS = 8;
/** The characters of the registers and the stack in all steps together. The rest of a trace is for the memory. */
const MAX_LENGTH = 0.75 * MAX_TRACE_LENGTH;

/** A name in a statement: `%xmm0` and `$f0` are found without their sign. */
const NAME = /\b[a-z]\w*/g;

const REGISTERS = "Registers";
const STACK = "Stack";
const MEMORY = "Memory";
/** What a place of the stack is said to hold that has the address after a call. */
const RETURN = "return to";

/** A function that has not returned. */
interface Frame {
  name: string;
  /** Its first instruction. */
  entry: number;
  /** Where it goes back to. */
  back: number;
  /** The stack pointer when it was called: its own places lie below. */
  base: number;
  /** Whether the call put `back` on the stack. */
  isPushed: boolean;
}

/** What the program put into a place of the stack: a number, or some that belong together. */
interface Put {
  /** The bytes of the place, and of one number there. */
  size: number;
  each: number;
  isReal: boolean;
  /** In words, where it came from. */
  from: string;
}

interface Kept {
  title: string;
  range: Range | undefined;
  groups: Group[];
  /** How many places the stack has. */
  depth: number;
  items: TraceStep["items"];
}

const plain = (data: string): TraceStep["items"][number] => ({ kind: "text/plain", data });

export class Steps {
  readonly #look: Look;
  readonly #memory: MemoryWatch;
  readonly #steps: Kept[] = [];
  #length = 0;
  /** The state after the last step, but for the memory. */
  #before: Group[];
  #sp: number;
  /** The lowest place of the stack: below `sp`, if the function at work wrote there. */
  #low: number;
  /** The most places that each stack had, by the title of its group. */
  readonly #deepest = new Map<string, number>();
  /** What was put on the stack, by its address. No two lie on each other. */
  readonly #put = new Map<number, Put>();
  readonly #frames: Frame[];
  /** Where the functions begin that were called. */
  readonly #entries: number[];
  /** The groups that the run uses, and `group name` for a cell of the machine's own groups. */
  readonly #used = new Set<string>([REGISTERS]);

  /** `seen` is the machine before the first step, which is at `entry`, in the function `name`. */
  constructor(look: Look, seen: Seen, { entry, name }: { entry: number; name: string }) {
    this.#look = look;
    this.#memory = new MemoryWatch(look);
    this.#sp = this.#low = seen.sp;
    this.#frames = [
      { name: name || "main program", entry, back: -1, base: look.top + 1, isPushed: false },
    ];
    this.#entries = [entry];
    // What stands there already is where this function goes back to.
    const { word, top } = look;
    if (this.#isStack(seen.sp))
      for (let at = seen.sp; at < top; at += word)
        this.#put.set(at, { size: word, each: word, isReal: false, from: RETURN });
    this.#before = this.#groups(seen);
  }

  get full(): boolean {
    return this.#steps.length === MAX_TRACE_STEPS || this.#length > MAX_LENGTH;
  }

  add(step: Step, seen: Seen) {
    const { title, range, stores = [], printed = [], next, uses = [], spoils = [] } = step;
    const { top } = this.#look;
    const low = this.#low;
    const written = this.#follow(step, seen.sp);
    const now = this.#groups(seen);
    const groups = this.#changes(now, written, low);
    this.#before = now;
    const words = new Set([...(title.toLowerCase().match(NAME) ?? []), ...uses]);
    const addresses = new Set<number>();
    for (const { title: group = "", cells } of groups)
      for (const { name = "", was, address } of cells) {
        const isNamed = name.match(NAME)?.some((word) => words.has(word));
        const isChanged = was !== undefined && !spoils.includes(name);
        if (group === STACK || isNamed || isChanged) this.#used.add(group).add(`${group} ${name}`);
        if (address !== undefined) addresses.add(address);
      }
    this.#memory.add(stores, { from: this.#low, to: top }, words, addresses);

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
    const depth = this.#depth();
    for (const { title: group = "", layout, cells } of groups)
      if (layout === "stack") {
        const places = group === STACK ? depth : cells.length;
        this.#deepest.set(group, Math.max(this.#deepest.get(group) ?? 0, places));
      }
    const sent = groups.map(({ cells }) =>
      cells.slice(0, Math.max(MAX_PLACES, seen.registers.length)),
    );
    this.#length += JSON.stringify([sent, items]).length;
    this.#steps.push({ title: title.slice(0, MAX_TITLE), range, groups, depth, items });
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
    const memory = this.#memory.shown();
    const lane = this.#settleVectors();
    if (this.#memory.isUsed) this.#used.add(MEMORY);
    const steps = this.#steps.map((step): TraceStep => {
      const state: State = { groups: this.#state(step, memory.next().value, lane) };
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

  /** The word that an address of the stack lies in. They are counted from where it starts. */
  #wordOf(address: number): number {
    const { word, top } = this.#look;
    return top - Math.ceil((top - address) / word) * word;
  }

  /** The stack cut where something was put, the lowest first: that, and what lies between two of these. */
  #parts(): { at: number; end: number; put?: Put }[] {
    const { top } = this.#look;
    if (!this.#isStack(this.#low)) return [];
    const parts: { at: number; end: number; put?: Put }[] = [];
    let from = this.#low;
    for (const [at, put] of [...this.#put].sort(([a], [b]) => a - b)) {
      if (at > from) parts.push({ at: from, end: at });
      from = at + put.size;
      parts.push({ at, end: from, put });
    }
    if (from < top) parts.push({ at: from, end: top });
    return parts;
  }

  /** How many places the stack has: each of what was put there, and each word of the rest. */
  #depth(): number {
    const { word } = this.#look;
    return this.#parts().reduce(
      (all, { at, end, put }) =>
        all + (put ? 1 : (this.#wordOf(end - 1) - this.#wordOf(at)) / word + 1),
      0,
    );
  }

  /** Takes away what was put from `from` to `to`. Of a number that goes on beyond that the rest stays. */
  #clear(from: number, to: number) {
    for (let at = from - WIDEST + 1; at < to; at++) {
      const put = this.#put.get(at);
      const end = at + (put?.size ?? 0);
      if (!put || end <= from) continue;
      this.#put.delete(at);
      for (const [start, size] of [
        [at, from - at],
        [to, end - to],
      ] as const) {
        if (size <= 0) continue;
        const isWhole = size % put.each === 0;
        this.#put.set(start, {
          size,
          each: isWhole ? put.each : size,
          isReal: isWhole && put.isReal,
          from: isWhole ? put.from : "",
        });
      }
    }
  }

  /** Puts something on the stack, and gives the address of its place. */
  #store(at: number, own: Put): number {
    const end = at + own.size;
    // One character or a short number in a larger one changes that.
    if (own.each < 4)
      for (let start = at; start > at - WIDEST; start--) {
        const old = this.#put.get(start);
        if (!old || old.size <= own.size || start + old.size < end) continue;
        if (old.each > own.each || (old.each === 1 && own.each === 1)) {
          this.#put.set(start, { ...old, from: old.from === own.from ? own.from : "" });
          return start;
        }
      }
    this.#clear(at, end);
    let [first, size] = [at, own.size];
    // Characters beside each other are one text.
    if (own.each === 1)
      for (let i = at - MAX_CHARACTERS; i <= end; i++) {
        const other = this.#put.get(i);
        if (other?.each !== 1 || size + other.size > MAX_CHARACTERS) continue;
        if (i !== end && i + other.size !== at) continue;
        this.#put.delete(i);
        first = Math.min(first, i);
        size += other.size;
      }
    this.#put.set(first, { ...own, size });
    return first;
  }

  /** Follows what a step does to the stack. Gives the places that it writes, and whether each is a new one. */
  #follow({ stores = [], call, pc }: Step, sp: number): Map<number, boolean> {
    const { word, top } = this.#look;
    const before = this.#sp;
    const isPushed = call !== undefined && sp < before;
    this.#sp = sp;
    this.#low = call || sp > before ? sp : Math.min(this.#low, sp);
    if (this.#isStack(sp))
      for (const { address } of stores)
        if (address >= sp - BELOW && address < sp) this.#low = Math.min(this.#low, address);
    if (call) {
      this.#frames.push({ ...call, entry: pc, base: before, isPushed });
      this.#entries.push(pc);
    } else
      while (this.#frames.length > 1 && this.#isOver(pc)) {
        this.#frames.pop();
        this.#low = sp;
      }

    for (const [at, { size }] of this.#put)
      if (at + size <= this.#low) this.#put.delete(at);
      else if (at < this.#low) this.#clear(at, this.#low);
    const written = new Map<number, boolean>();
    for (const { address, size, each: whole = size, isReal = false, from = "" } of stores) {
      // A vector of which nothing is known is halves.
      const each = whole > WIDEST ? word : whole;
      const end = Math.min(address + size, top);
      for (let at = Math.max(address, this.#low); at < end; ) {
        const next = at + (each === 1 ? MAX_CHARACTERS : Math.max(each, word));
        const isBack = isPushed && at >= sp && at < before;
        const isOld = this.#put.has(at);
        const own = { size: Math.min(next, end) - at, each, isReal, from: isBack ? RETURN : from };
        const place = this.#store(at, own);
        written.set(place, written.get(place) || (!isOld && place === at));
        at = next;
      }
    }
    return written;
  }

  /** Whether the function that was called last has returned, or was left. */
  #isOver(pc: number): boolean {
    const last = this.#frames.at(-1);
    if (!last || this.#sp !== last.base) return last !== undefined && this.#sp > last.base;
    if (last.isPushed || pc === last.back) return true;
    // A jump to the code of one that called it.
    const entry = this.#entries.reduce((all, one) => (one <= pc ? Math.max(all, one) : all), -1);
    return entry !== last.entry && this.#frames.some((frame) => frame.entry === entry);
  }

  /** The lowest places of the stack, each with its address and its bytes, and what was put there. */
  #places(): { at: number; size: number; put?: Put }[] {
    const { word } = this.#look;
    const places: { at: number; size: number; put?: Put }[] = [];
    for (const { at: start, end, put } of this.#parts())
      for (let at = start; at < end && places.length < MAX_COMPARED; ) {
        const size = put ? put.size : Math.min(this.#wordOf(at) + word, end) - at;
        places.push({ at, size, ...(put ? { put } : {}) });
        at += size;
      }
    return places;
  }

  #groups({ registers, others = [] }: Seen): Group[] {
    const places = this.#places();
    const last = places.at(-1);
    const bytes = this.#look.read(this.#low, last ? last.at + last.size - this.#low : 0);
    let frame: Frame | undefined;
    const cells = places.map(({ at, size, put }): Cell => {
      const start = at - this.#low;
      const above = frame;
      frame = this.#frames.findLast(({ base }) => base > at);
      return {
        name: hex(at),
        ...this.#place(at, bytes.subarray(start, start + size), put),
        place: { at, size },
        ...(frame && frame !== above ? { section: frame.name } : {}),
      };
    });
    return [
      { title: REGISTERS, cells: registers },
      ...others,
      { title: STACK, layout: "stack", cells },
    ];
  }

  /** What stands in a place of the stack. */
  #place(at: number, bytes: Uint8Array, put?: Put): Omit<Cell, "name"> {
    if (!put) return { ...valueAt(this.#look, at, bytes), unused: true };
    const { each, isReal, from } = put;
    // That a character came from a register says little.
    if (each === 1 && bytes[0] !== 0 && isText(bytes)) return { value: quoted(bytes) };
    if (each < bytes.length) {
      const all = Array.from({ length: bytes.length / each }, (_, i) => {
        const bits = bitsOf(bytes.subarray(i * each, (i + 1) * each));
        return isReal ? real(bits, 8 * each) : number(bits, 8 * each).value;
      });
      return { ...values(all), ...(from && each > 1 ? { note: from } : {}) };
    }
    const value = valueAt(this.#look, at, bytes, isReal);
    const { note, address } = value;
    if (!from) return value;
    const name = address === undefined ? "" : note;
    if (from === RETURN) return { ...value, note: name ? `${RETURN} ${name}` : "return address" };
    return { ...value, note: name ? `${name}, ${from}` : from };
  }

  /**
   * What changed since the last step. Of the stack: `written` are the places that the step wrote, and whether each is
   * a new one, and `low` is where the stack ended before.
   */
  #changes(now: Group[], written: ReadonlyMap<number, boolean>, low: number): Group[] {
    const sizes = new Map(
      this.#before.flatMap(({ cells }) =>
        cells.flatMap(({ place }) => (place ? [[place.at, place.size] as const] : [])),
      ),
    );
    return stateChanges(now, this.#before).map((group, i) => ({
      ...group,
      cells: (now[i]?.cells ?? []).map((cell, k): Cell => {
        const was = group.cells[k]?.was;
        const { place, before } = cell;
        if (place) {
          if (place.at < low || written.get(place.at)) return { ...cell, was: null };
          // A place that is only cut in another way was there before.
          if (!written.has(place.at) && sizes.get(place.at) !== place.size) return cell;
        }
        if (before === undefined) return was === undefined ? cell : { ...cell, was };
        return before === cell.value ? cell : { ...cell, was: before };
      }),
    }));
  }

  /**
   * Splits each vector that is only zeros into the numbers that it holds later, so that its boxes are there from the
   * first step. Gives the bytes of the smallest number in a vector.
   */
  #settleVectors(): number {
    let least = Number.POSITIVE_INFINITY;
    const later = new Map<string, Pick<Cell, "value" | "count">>();
    for (const cell of this.#steps
      .toReversed()
      .flatMap(({ groups }) => groups.flatMap(({ cells }) => cells))) {
      const { name = "", value, size, count = 1 } = cell;
      if (size === undefined) continue;
      if (value !== "0") {
        const zero = value.includes(".") ? "0.0" : "0";
        later.set(name, values(Array.from({ length: count }, () => zero)));
        least = Math.min(least, size / count);
      } else Object.assign(cell, later.get(name));
    }
    return least;
  }

  /** The state after a step, as the page gets it. */
  #state({ groups, depth }: Kept, memory: Shown, leastLane: number): StateGroup[] {
    const all = [...groups, { title: MEMORY, cells: memory.cells }];
    const shown = all.flatMap((group) => this.#shown(group, depth));
    const stack = shown.find(({ title }) => title === STACK);
    const places = groups.flatMap(({ cells }) => cells.flatMap(({ place }) => place ?? []));
    /** The cell of an address. One of the stack is named also where it is out of sight, so that it reads the same. */
    const find = (address: number) => {
      if (!stack || !this.#isStack(address)) return memory.find(address);
      const place = places.find(({ at, size }) => address >= at && address < at + size);
      return { name: hex(place?.at ?? address) };
    };
    // An array beside the vectors that it is loaded into is as long as they are. Alone it needs no size.
    const isSized = ({ address, note, size = 0, count = 1 }: Cell) =>
      address === undefined && !note && size / count >= leastLane;
    return shown.map((group) => ({
      ...group,
      cells: group.cells.map((cell): Cell => {
        const { address, before, place, size, ...rest } = cell;
        const to = address === undefined || cell.unused ? undefined : find(address);
        return {
          ...rest,
          ...(size && (group.title !== MEMORY || isSized(cell)) ? { size } : {}),
          ...(to && to.name !== cell.name ? { to } : {}),
        };
      }),
    }));
  }

  /** A group as it is shown: in every step, if the run uses it, so that nothing moves. */
  #shown({ title = "", layout, cells }: Group, depth: number): Group[] {
    if (!this.#used.has(title)) return [];
    let shown = cells;
    if (title === STACK) {
      // Whose places they are says nothing where all are one's.
      const isOne = this.#entries.length === 1;
      shown = cells
        .slice(0, MAX_PLACES)
        .map(({ section, ...cell }) => (isOne || !section ? cell : { ...cell, section }));
      if (depth > MAX_PLACES) shown.push({ value: "…", note: `${depth - MAX_PLACES} more` });
    } else if (title === REGISTERS)
      shown = cells.map((cell) =>
        this.#used.has(`${title} ${cell.name}`) ? cell : { ...cell, unused: true },
      );
    else if (title !== MEMORY)
      shown = cells.filter(({ name = "" }) => this.#used.has(`${title} ${name}`));
    if (shown.length === 0) shown = [{ value: "empty", unused: true }];
    if (!layout) return [{ title, cells: shown }];
    return [
      {
        title,
        layout,
        room: Math.min(this.#deepest.get(title) ?? 0, MAX_PLACES + 1),
        cells: shown,
      },
    ];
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

/** What points where after a step, and whose places the stack has, for the checks: the list does not say it. */
export const stepMarks = ({ items }: TraceStep): string[] =>
  items
    .flatMap(({ kind, data }) => (kind === STATE_KIND ? (data as { groups: Group[] }).groups : []))
    .flatMap(({ cells }) => cells)
    .flatMap(({ name = "", section, to }) => [
      ...(section === undefined ? [] : [`${name} is ${section}'s`]),
      ...(to ? [`${name} -> ${to.name}${to.index === undefined ? "" : `[${to.index}]`}`] : []),
    ]);
