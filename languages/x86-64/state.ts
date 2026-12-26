/** What a program left, for a page's tests (../expectations.ts). */
import { roomAt, type State } from "../expectations.ts";
import type { Machine } from "./machine.ts";
import type { Program } from "./program.ts";
import { NAMES } from "./show.ts";

/** The bits of each name in a row of `NAMES`. */
const WIDTHS = [64, 32, 16, 8, 8];

export function state(program: Program, machine: Machine, output: string, exit: number): State {
  const { general, vectors } = machine.registers();
  return {
    output,
    exit,
    register(written) {
      const name = written.toLowerCase().replace(/^%/, "");
      const vector = vectors[Number(/^xmm(\d+)$/.exec(name)?.[1] ?? Number.NaN)];
      if (vector) {
        const view = new DataView(vector.buffer, vector.byteOffset, 8);
        return { bits: view.getBigUint64(0, true), width: 64, real: true };
      }
      const at = NAMES.findIndex((names) => names.includes(name));
      const part = NAMES[at]?.indexOf(name);
      if (part === undefined) return undefined;
      // `ah` is the second byte.
      const bits = (general[at] ?? 0n) >> (part === 4 ? 8n : 0n);
      return { bits, width: WIDTHS[part] ?? 64 };
    },
    label(name) {
      const address = program.labels.find(([label]) => label === name)?.[1];
      if (address === undefined) return undefined;
      const section = program.sections.find(
        ({ start, size }) => address >= start && address < start + size,
      );
      const places = program.labels.map(([, at]) => at);
      return {
        address,
        room: roomAt(address, places, section ? section.start + section.size : address),
      };
    },
    read: (address, size) => machine.read(address, size),
  };
}
