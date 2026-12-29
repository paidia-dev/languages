import { type Item, STATE_KIND, type State } from "@paidia/protocol";
import { expect, test } from "vitest";
import {
  flags,
  type Look,
  number,
  parts,
  real,
  type Step,
  Steps,
  type TraceData,
} from "./steps.ts";

/** What a trace holds. */
const stepsOf = (items: Item[]) => items.flatMap(({ data }) => (data as TraceData).steps);

const RETURN = { start: { line: 4, character: 0 }, end: { line: 4, character: 8 } };
const TOP = 0x3000;

/** A machine of one register, whose memory starts as zeros, and the stack's part of it at 0x2000. */
function machine() {
  const memory = new DataView(new ArrayBuffer(TOP));
  const look: Look = {
    word: 8,
    top: TOP,
    bottom: 0x2000,
    read: (address, size) => new Uint8Array(memory.buffer.slice(address, address + size)),
    initial: (_, size) => new Uint8Array(size),
    label: (address) => (address < 0x2000 ? `data+${address}` : ""),
    leads: (bits) => (bits === 0x40n ? { name: "fact+15", range: RETURN } : undefined),
  };
  let [r0, sp] = [0n, TOP];
  const seen = () => ({
    registers: [{ name: "r0", ...number(r0, 64) }, flags(r0 === 0n ? ["Z"] : [])],
    others: [
      { title: "Floating point", cells: ["f0", "f1"].map((name) => ({ name, value: "0.0" })) },
    ],
    sp,
  });
  const steps = new Steps(look, seen());
  const add = (step: Partial<Step> = {}) => steps.add({ title: "x", ...step }, seen());
  const store = (address: number, value: bigint, size: 1 | 8 = 8, isReal = false) => {
    if (size === 1) memory.setUint8(address, Number(value));
    else memory.setBigUint64(address, value, true);
    return { address, size, isReal };
  };
  return {
    steps,
    add,
    store,
    set(value: bigint) {
      r0 = value;
      add();
    },
    push(value: bigint) {
      sp -= 8;
      add({ stores: [store(sp, value)] });
    },
    pop(count: number) {
      sp += 8 * count;
      add();
    },
    /** A group of each step. */
    all(title: string) {
      return stepsOf(steps.items(false, [STATE_KIND])).map(
        ({ items: [state] }) =>
          (state?.data as State | undefined)?.groups.find((group) => group.title === title)?.cells,
      );
    },
  };
}

test("a number has its sign, its bits where they say more, and the place it leads to", () => {
  expect(number(255n, 64)).toEqual({ value: "255" });
  expect(number(256n, 64)).toEqual({ value: "256", note: "0x100" });
  expect(number(0xfffffffen, 32)).toEqual({ value: "-2", note: "0xfffffffe" });
  expect(number(64n, 64, { name: "fact", range: RETURN })).toEqual({
    value: "0x40",
    note: "fact",
    range: RETURN,
  });
  // The protocol limits the length of a name.
  expect(number(64n, 64, { name: "fact".repeat(100) }).note).toBe(`${"fact".repeat(25)}…`);
});

test("a floating-point number has the fewest digits that name it, and a point", () => {
  expect(real(0x3dcccccdn, 32)).toBe("0.1");
  expect(real(0x80000000n, 32)).toBe("-0.0");
  expect(real(0x3fd5555555555555n, 64)).toBe("0.3333333333333333");
  expect(real(0xc000a000000000000000n, 80)).toBe("-2.5");
});

test("a step says what it was that it changed", () => {
  const { set, all } = machine();
  set(5n);
  set(5n);
  expect(all("Registers")).toEqual([
    [
      { name: "r0", value: "5", was: "0" },
      { name: "flags", value: "none", was: "Z" },
    ],
    [
      { name: "r0", value: "5" },
      { name: "flags", value: "none" },
    ],
  ]);
});

test("the stack: a return address, sixteen places at most, and none new that comes back", () => {
  const { push, pop, all } = machine();
  push(0x40n);
  for (let i = 0n; i < 17n; i++) push(i);
  pop(1);
  pop(17);
  const steps = all("Stack");
  expect(steps[0]).toEqual([
    { name: "0x2ff8", value: "0x40", note: "fact+15", range: RETURN, was: null },
  ]);
  expect(steps[17]).toHaveLength(17);
  expect(steps[17]?.[0]).toEqual({ name: "0x2f70", value: "16", was: null });
  expect(steps[17]?.[16]).toEqual({ value: "…", note: "2 more" });
  expect(steps[18]?.some(({ was }) => was !== undefined)).toBe(false);
  expect(steps[19]).toEqual([{ value: "empty" }]);
});

test("the memory: what was there, a part of a place, a character, and the last sixteen", () => {
  const { add, store, push, all } = machine();
  add();
  add({ stores: [store(0x100, 7n)] });
  add({ stores: [store(0x101, 1n, 1)] });
  add({ stores: [store(0x200, 65n, 1)] });
  // Below the stack, which then grows over it.
  add({ stores: [store(TOP - 8, 0x3ff8000000000000n, 8, true)] });
  push(3n);
  for (let i = 0; i < 16; i++) add({ stores: [store(0x300 + 8 * i, 0n)] });
  const steps = all("Memory");
  expect(steps.slice(0, 6)).toEqual([
    [{ value: "nothing written yet" }],
    [{ name: "0x100 data+256", value: "7", was: "0" }],
    [{ name: "0x100 data+256", value: "263", note: "0x107", was: "7" }],
    [
      { name: "0x100 data+256", value: "263", note: "0x107" },
      { name: "0x200 data+512", value: "65", note: "'A'", was: "0" },
    ],
    [
      { name: "0x100 data+256", value: "263", note: "0x107" },
      { name: "0x200 data+512", value: "65", note: "'A'" },
      { name: "0x2ff8", value: "1.5", was: "0.0" },
    ],
    [
      { name: "0x100 data+256", value: "263", note: "0x107" },
      { name: "0x200 data+512", value: "65", note: "'A'" },
    ],
  ]);
  // One that is written with what stood there is told too.
  expect(steps.at(-1)?.slice(-2)).toEqual([
    { name: "0x378 data+888", value: "0", was: "0" },
    { value: "…", note: "written earlier" },
  ]);
  expect(steps.at(-1)).toHaveLength(17);
});

test("a group is there if the run uses it, with the registers that it uses", () => {
  const { add, all } = machine();
  add();
  add({ title: "fadd f1, f1" });
  expect(all("Floating point")).toEqual([
    [{ name: "f1", value: "0.0" }],
    [{ name: "f1", value: "0.0" }],
  ]);
  expect(all("Stack")).toEqual([undefined, undefined]);
});

test("an older page gets what changed as text", () => {
  const { steps, add, store, set } = machine();
  set(300n);
  add({ stores: [store(0x100, 7n)], printed: [{ stream: "stdout", text: "a\n" }], next: "line 3" });
  add();
  steps.end([]);
  const texts = stepsOf(steps.items(false, ["text/plain"])).map(({ items }) =>
    items.map(({ data }) => data),
  );
  expect(texts).toEqual([
    ["r0: 300 (0x12c), was 0\nflags: none, was Z"],
    ["0x100 data+256: 7, was 0", 'Prints "a\\n".', "Goes on at line 3."],
    ["The program ends."],
  ]);
});

test("the instructions of one statement are numbered", () => {
  const part = parts(
    new Map([
      [0, "li"],
      [4, "li"],
      [8, "ret"],
    ]),
  );
  expect([0, 4, 8].map(part)).toEqual([" (1/2)", " (2/2)", ""]);
});
