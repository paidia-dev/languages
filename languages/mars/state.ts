/** What a program left, for a page's tests (../expectations.ts). */
import { roomAt, type State } from "../expectations.ts";
import type { Dialect, Names } from "./dialect.ts";
import { layout, type Program } from "./simulator.ts";

/** How many numbers `getSymbolValues` holds of one. */
const SYMBOL = 4;

/** It holds until the simulator gets another program. */
export function state(
  program: Program,
  dialect: Dialect,
  text: string,
  output: string,
  exit: number,
): State {
  const whole = dialect.bits(program);
  const real = dialect.floatingBits(program);
  /** A register by any of its names, in MIPS also without the `$`. */
  const find = (all: Names[], name: string) =>
    all.findIndex((names) => names.includes(name) || names.includes(`$${name}`));
  return {
    output,
    exit,
    register(name) {
      const bits = whole[find(dialect.whole, name)];
      if (bits !== undefined) return { bits, width: dialect.width(text) };
      const number = real[find(dialect.floating, name)];
      return number && { ...number, real: true };
    },
    label(name) {
      const places = program.getSymbolValues();
      const all = Array.from(program.getSymbolNames(), (label, i) => ({
        label,
        at: (places[SYMBOL * i] ?? 0) >>> 0,
      }));
      const address = all.find(({ label }) => label === name)?.at;
      if (address === undefined) return undefined;
      const items = layout(program);
      const own = items.find(
        (item) => address >= item.address && address < item.address + item.length,
      );
      const end = Math.max(
        address,
        ...items.filter(({ section }) => section === own?.section).map((i) => i.address + i.length),
      );
      return {
        address,
        room: roomAt(
          address,
          all.map(({ at }) => at),
          end,
        ),
      };
    },
    read: (address, size) => Uint8Array.from(program.readMemoryBytes(address, size)),
  };
}
