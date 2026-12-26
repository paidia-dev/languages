/** What a program left, for a page's tests (../expectations.ts): its variables, in the program's own memory. */
import type { State } from "../expectations.ts";
import { mask } from "./text.ts";

interface Variable {
  name: string;
  /** The bytes that its type takes; missing for one that has no plain size here. */
  size: number | undefined;
}

// Not one that is another file's, LLVM's own or a thread's: an alias cannot stand for it.
const VARIABLE =
  /^[ \t]*@([\w.$-]+)[ \t]*=(?!.*\b(?:external|extern_weak|available_externally|appending|thread_local)\b)[^\n]*?\b(?:global|constant)[ \t]+([^\n]*)/gm;

/** The bytes of a type of whole or floating-point numbers, or of an array of them. */
function sizeOf(type: string): number | undefined {
  const [, count, of = ""] = /^\[\s*(\d+)\s+x\s+(.*)$/.exec(type) ?? [];
  if (count !== undefined) {
    const each = sizeOf(of);
    return each && Number(count) * each;
  }
  const bits = Number(/^i(8|16|32|64)\b/.exec(type)?.[1]);
  if (bits) return bits / 8;
  return { float: 4, double: 8 }[/^\w+/.exec(type)?.[0] ?? ""];
}

/** What the variable of a number is exported as: a name that the C library has not. */
const place = (at: number) => `playground.place.${at}`;

/** Definitions for the end of the program's text that make its variables seen from outside, and their names. */
export function exported(text: string): { definitions: string; names: string[] } {
  const all = variables(text);
  return {
    definitions: all.map(({ name }, at) => `@${place(at)} = alias i8, ptr @${name}\n`).join(""),
    names: all.map((_, at) => place(at)),
  };
}

/** The variables that a text defines. */
const variables = (text: string): Variable[] =>
  [...mask(text).matchAll(VARIABLE)].map(([, name = "", type = ""]) => ({
    name,
    size: sizeOf(type),
  }));

export const state = (
  text: string,
  exports: WebAssembly.Exports,
  output: string,
  exit: number,
): State => ({
  output,
  exit,
  names: "variable",
  register: () => undefined,
  label(written) {
    const name = written.replace(/^@/, "");
    const all = variables(text);
    const at = all.findIndex((variable) => variable.name === name);
    const found = exports[place(at)] as WebAssembly.Global | undefined;
    // In a program for 64 bits an address is a `bigint`.
    return found && { address: Number(found.value), room: all[at]?.size };
  },
  read(address, size) {
    const { buffer } = exports["memory"] as WebAssembly.Memory;
    return new Uint8Array(buffer).slice(address, address + size);
  },
});
