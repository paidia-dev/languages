/** What the steps of an assembly program (steps.ts) say of a register or a place in the memory: numbers as text. */
import type { Range, StateCell } from "@paidia/protocol";

/** What lies at an address. */
export interface Place {
  /** The label there or before it: `fact+15`. */
  name?: string | undefined;
  /** The statement there. */
  range?: Range | undefined;
}

/** A cell of a state, with what the framework draws of it as memory cells, and what the steps make that of. */
export interface Cell extends StateCell {
  /** `value` is so many values, with a space between each two. */
  count?: number;
  /** How large it is beside the others of its group: its bytes. */
  size?: number;
  /** The cell that it points at, and which of the values there. */
  to?: { name: string; index?: number };
  /** The flags that `value` may name. */
  flags?: string[];
  /** The program does not use it, or has not written it yet. */
  unused?: true;
  /** The function whose places begin here. */
  section?: string;
  /** The value, where it is an address: `to` is found from it. */
  address?: number;
  /** Where it lies on the stack, and its bytes. */
  place?: { at: number; size: number };
  /** What it was, written as `value` is; the same as `value` if nothing changed. Without it the steps compare. */
  before?: string;
}

/** The characters of a label. */
const MAX_LABEL = 100;
/** The characters that are shown of a text in the memory. */
const MAX_TEXT = 64;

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

export const short = (label: string) =>
  label.length > MAX_LABEL ? `${label.slice(0, MAX_LABEL)}…` : label;

export type Value = Pick<Cell, "value" | "count" | "note" | "range" | "address">;

/** The low `width` bits of a number: with its sign, or in hexadecimal if it leads to a place. */
export function number(bits: bigint, width: number, place?: Place): Value {
  const unsigned = BigInt.asUintN(width, bits);
  if (place) {
    const { name, range } = place;
    return {
      value: hex(unsigned),
      ...(name ? { note: short(name) } : {}),
      ...(range ? { range } : {}),
      address: Number(unsigned),
    };
  }
  const value = String(BigInt.asIntN(width, bits));
  // Its bits, where the digits do not show them.
  return unsigned > 255n ? { value, note: hex(unsigned) } : { value };
}

/** Bytes as a number, the lowest first. */
export const bitsOf = (bytes: Uint8Array) =>
  bytes.reduceRight((all, byte) => (all << 8n) | BigInt(byte), 0n);

/** Several values, the first one first; one alone is not counted. */
export const values = (all: readonly string[]): Value => ({
  value: all.join(" "),
  ...(all.length > 1 ? { count: all.length } : {}),
});

/** The flags that are on, of those that a program can meet. */
export const flags = (on: readonly string[], all: readonly string[]): Cell => ({
  name: "flags",
  value: all.filter((flag) => on.includes(flag)).join(" ") || "none",
  flags: [...all],
});

/** Whether bytes are all characters, line feeds, tabs or the 0 that ends a text. */
export const isText = (bytes: Uint8Array) =>
  bytes.every((byte) => (byte >= 32 && byte < 127) || [0, 9, 10, 13].includes(byte));

/**
 * A byte as a character in quotes, or as a number: the 0 that ends a text, and what is none. A space is written as
 * `␣`, since spaces stand between values.
 */
export function character(byte: number): string {
  if (byte === 0 || !isText(Uint8Array.of(byte))) return String(byte);
  if (byte === 32) return "'␣'";
  const sign = String.fromCharCode(byte);
  return `'${sign === '"' ? sign : JSON.stringify(sign).slice(1, -1)}'`;
}

/** Bytes as a text in quotes, up to the 0 that ends it. */
export function quoted(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  const text = [...new TextDecoder().decode(end < 0 ? bytes : bytes.subarray(0, end))];
  return `${JSON.stringify(text.slice(0, MAX_TEXT).join(""))}${text.length > MAX_TEXT ? "…" : ""}`;
}
