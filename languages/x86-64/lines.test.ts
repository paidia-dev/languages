import { expect, test } from "vitest";
import { rows } from "./lines.ts";

/** A table of DWARF 3 with `program` as its rows. */
function table(program: number[]): Uint8Array {
  const head = [1, 1, -5 & 0xff, 14, 13, 0, 1, 1, 1, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0];
  const length = 2 + 4 + head.length + program.length;
  return Uint8Array.from([length, 0, 0, 0, 3, 0, head.length, 0, 0, 0, ...head, ...program]);
}
const START = [0, 9, 2, 0x00, 0x10, 0x40, 0, 0, 0, 0, 0];
const END = [0, 1, 1];

test("the first line has its row, and each opcode moves the address and the line", () => {
  // The address, a line further, 5 bytes and one line by one opcode, then by three.
  const special = 13 + 5 * 14 + (1 + 5);
  expect([...rows(table([...START, 3, 2, 1, special, 2, 3, 3, 0x7f, 1, ...END]))]).toEqual([
    [0x401000, 3],
    [0x401005, 4],
    [0x401008, 3],
  ]);
});

test("several tables follow each other", () => {
  const one = table([...START, 1, ...END]);
  const two = table([...START.with(4, 0x20), 3, 9, 1, ...END]);
  expect([...rows(Uint8Array.from([...one, ...two]))]).toEqual([
    [0x401000, 1],
    [0x402000, 10],
  ]);
});
