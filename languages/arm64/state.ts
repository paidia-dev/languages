/** What a program left, for a page's tests (../expectations.ts). */
import { roomAt, type State } from "../expectations.ts";
import type { Program } from "./assembler.ts";
import type { Machine } from "./machine.ts";

const NAMED: Record<string, number> = { sp: 31, wsp: 31, fp: 29, lr: 30 };

/** The number of a register and its bits: `x0` has 64, `w0` the low 32 of them. */
function register(name: string): { at: number; width: number } | undefined {
  const [, kind, digits] = /^([xw])(\d|[12]\d|30)$/.exec(name) ?? [];
  const at = digits === undefined ? NAMED[name] : Number(digits);
  return at === undefined ? undefined : { at, width: (kind ?? name[0]) === "w" ? 32 : 64 };
}

export const state = (program: Program, machine: Machine, output: string, exit: number): State => ({
  output,
  exit,
  register(name) {
    const found = register(name.toLowerCase());
    return found && { bits: machine.register_file[found.at] ?? 0n, width: found.width };
  },
  label(name) {
    const address = program.labels.find(([label]) => label === name)?.[1];
    if (address === undefined) return undefined;
    const section = program.sections.find(({ start, end }) => address >= start && address < end);
    const places = program.labels.map(([, at]) => at);
    return { address, room: roomAt(address, places, section?.end ?? address) };
  },
  read(address, size) {
    const { memory } = machine.memory;
    if (!memory) return new Uint8Array();
    const end = Math.min(memory.byteLength, address + size);
    return new Uint8Array(memory.buffer, memory.byteOffset + address, end - address).slice();
  },
});
