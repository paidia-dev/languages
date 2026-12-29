import { type Item, MAX_TRACE_STEPS, STATE_KIND } from "@paidia/protocol";
import { expect, test } from "vitest";
import { type Group, parts, type Step, Steps } from "./steps.ts";
import { dataOf, type Look } from "./steps-memory.ts";
import { type Cell, flags, number, type Place, real } from "./steps-values.ts";
import type { TraceData } from "./trace.ts";

/** What a trace holds. */
const stepsOf = (items: Item[]) => items.flatMap(({ data }) => (data as TraceData).steps);

const RETURN = { start: { line: 4, character: 0 }, end: { line: 4, character: 8 } };
const TOP = 0x3000;

/** A program whose data starts at 0x100, with room for eight numbers and a text after its array. */
const DATA = `
numbers: .quad 3, 0x40, 4  # 5
word:    .ascii "Ada"
         .byte 0
room:    .skip 64
`;
const LABELS: [name: string, address: number][] = [
  ["numbers", 0x100],
  ["word", 0x118],
  ["room", 0x11c],
];

/** A machine of one register, whose memory starts as zeros, and the stack's part of it at 0x2000. */
function machine({
  text = "",
  first = "main",
  leads = (_: bigint): Place | undefined => undefined,
  others = (): Group[] => [
    { title: "Floating point", cells: ["f0", "f1"].map((name) => ({ name, value: "0.0" })) },
  ],
} = {}) {
  const memory = new DataView(new ArrayBuffer(TOP));
  const look: Look = {
    word: 8,
    top: TOP,
    bottom: 0x2000,
    read: (address, size) => new Uint8Array(memory.buffer.slice(address, address + size)),
    initial: (_, size) => new Uint8Array(size),
    label: (address) => (address < 0x2000 ? `data+${address}` : ""),
    leads: (bits) => (bits === 0x40n ? { name: "fact+15", range: RETURN } : leads(bits)),
    data: text ? dataOf(text, 4, LABELS, [{ start: 0x100, end: 0x200 }]) : [],
  };
  let [r0, sp] = [0n, TOP];
  const seen = () => ({
    registers: [
      { name: "r0", ...number(r0, 64, look.leads(r0, 0)) },
      flags(r0 === 0n ? ["Z"] : [], ["Z", "N"]),
    ],
    others: others(),
    sp,
  });
  const steps = new Steps(look, seen(), { entry: 0, name: first });
  const add = (step: Partial<Step> = {}) => steps.add({ title: "x", pc: 0, ...step }, seen());
  const store = (address: number, value: bigint, size: 1 | 8 = 8, isReal = false) => {
    if (size === 1) memory.setUint8(address, Number(value));
    else memory.setBigUint64(address, value, true);
    return { address, size, isReal };
  };
  /** A group of each step. */
  const groups = (title: string) =>
    stepsOf(steps.items(false, [STATE_KIND])).map(({ items: [state] }) =>
      (state?.data as { groups: Group[] } | undefined)?.groups.find(
        (group) => group.title === title,
      ),
    );
  return {
    steps,
    add,
    store,
    set(value: bigint) {
      r0 = value;
      add();
    },
    push(value: bigint, step: Partial<Step> = {}) {
      sp -= 8;
      add({ stores: [store(sp, value)], ...step });
    },
    pop(count: number, pc = 0) {
      sp += 8 * count;
      add({ pc });
    },
    groups,
    all: (title: string): (Cell[] | undefined)[] => groups(title).map((group) => group?.cells),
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
    address: 64,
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
      { name: "flags", value: "none", was: "Z", flags: ["Z", "N"] },
    ],
    [
      { name: "r0", value: "5" },
      { name: "flags", value: "none", flags: ["Z", "N"] },
    ],
  ]);
});

test("the stack: a return address, sixteen places at most, and none new that comes back", () => {
  const { push, pop, all, groups } = machine();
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
  expect(steps[19]).toEqual([{ value: "empty", unused: true }]);
  // The page keeps that much room in every step.
  expect(groups("Stack")[0]?.room).toBe(17);
});

test("the memory: what was there, a part of a place, a character, and the last sixteen", () => {
  const { add, store, push, all } = machine();
  add();
  add({ stores: [store(0x100, 7n)] });
  add({ stores: [store(0x101, 1n, 1)] });
  add({ stores: [store(0x200, 65n, 1)] });
  // Below the stack: a function without a frame has its own values there.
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
    ],
    [
      { name: "0x100 data+256", value: "263", note: "0x107" },
      { name: "0x200 data+512", value: "65", note: "'A'" },
    ],
  ]);
  expect(all("Stack")[4]).toEqual([{ name: "0x2ff8", value: "1.5", was: null }]);
  // One that is written with what stood there is told too.
  expect(steps.at(-1)?.slice(-2)).toEqual([
    { name: "0x378 data+888", value: "0", was: "0" },
    { value: "…", note: "written earlier" },
  ]);
  expect(steps.at(-1)).toHaveLength(17);
});

test("the stack has a section for each function, until it returns or is left", () => {
  const { push, pop, all } = machine();
  const call = (name: string, pc: number) => ({ pc, call: { name, back: 0x40 } });
  push(1n);
  push(0x40n, call("outer", 0x100));
  push(2n, { pc: 0x104 });
  push(0x40n, call("inner", 0x200));
  // Back in `outer`, then on in `main` from inside of `inner`.
  pop(1, 0x40);
  push(0x40n, call("inner", 0x200));
  pop(3, 0x44);
  const sections = all("Stack").map((cells) => cells?.map(({ section = "" }) => section));
  expect(sections).toEqual([
    ["main"],
    ["outer", "main"],
    ["outer", "", "main"],
    ["inner", "outer", "", "main"],
    ["outer", "", "main"],
    ["inner", "outer", "", "main"],
    ["main"],
  ]);
  expect(all("Stack")[1]?.[0]?.note).toBe("return to fact+15");
});

test("each number on the stack is a place, with an address of its own", () => {
  const { add, store, pop, set, groups, all } = machine({
    leads: (bits) => (bits > 0x2000n ? {} : undefined),
  });
  const half = (at: number, value: bigint, from: string) => {
    for (let i = 0; i < 4; i++) store(at + i, (value >> BigInt(8 * i)) & 0xffn, 1);
    return { stores: [{ address: at, size: 4, from }] };
  };
  pop(-3);
  add(half(TOP - 4, 5n, "from r1"));
  add(half(TOP - 8, 0xffffffffn, "from r2"));
  add({ stores: [store(TOP - 8, 6n)] });
  add({ stores: [store(TOP - 17, 72n, 1)] });
  add({ stores: [store(TOP - 16, 105n, 1)] });
  set(BigInt(TOP - 16));
  const shown = all("Stack").map((cells = []) =>
    cells.map(({ name, value, note, unused, was }) =>
      [name, value, note, unused && "unused", was === null ? "new" : was && `was ${was}`]
        .filter(Boolean)
        .join(" "),
    ),
  );
  const [low, middle] = ["0x2fe8 0 unused", "0x2ff0 0 unused"];
  expect(shown).toEqual([
    [`${low} new`, `${middle} new`, "0x2ff8 0 unused new"],
    // What nobody wrote beside a number is a place too.
    [low, middle, "0x2ff8 0 unused", "0x2ffc 5 from r1 new"],
    [low, middle, "0x2ff8 -1 from r2 new", "0x2ffc 5 from r1"],
    // Written whole it is one place again.
    [low, middle, "0x2ff8 6 was -1"],
    [low, '0x2fef "H" new', middle, "0x2ff8 6"],
    // Characters beside each other are one text.
    [low, '0x2fef "Hi" was "H"', "0x2ff1 0 unused", "0x2ff8 6"],
    [low, '0x2fef "Hi"', "0x2ff1 0 unused", "0x2ff8 6"],
  ]);
  expect(groups("Registers").at(-1)?.cells[0]?.to).toEqual({ name: "0x2fef" });
  expect(groups("Stack")[0]?.room).toBe(4);
});

test("the data at a label is a row, in which a register points at a number", () => {
  const { add, set, store, groups, all } = machine({
    text: DATA,
    leads: (bits) => (bits >= 0x100n && bits < 0x200n ? { name: "data" } : undefined),
  });
  for (const [i, value] of [3n, 0x40n, 4n].entries()) store(0x100 + 8 * i, value);
  set(0x110n);
  add({ title: "load word" });
  // Of a buffer that part is shown which the program wrote.
  for (const [i, letter] of [72n, 105n].entries()) add({ stores: [store(0x120 + i, letter, 1)] });
  const [, , , cells] = all("Memory");
  expect(groups("Registers")[0]?.cells[0]?.to).toEqual({ name: "0x100 data+256", index: 2 });
  expect(cells).toEqual([
    { name: "0x100 data+256", value: "0 0 0", count: 3 },
    { name: "0x118 data+280", value: '""' },
    { name: "0x120 data+288", value: "'H' 'i'", count: 2, was: "'H' 0" },
  ]);
});

test("a vector has its boxes from the first step on, and an array beside it is as long", () => {
  let vector: Cell = { name: "v0", size: 16, value: "0" };
  const { add, all } = machine({
    text: DATA,
    others: () => [{ title: "Vectors", cells: [{ ...vector }] }],
  });
  add({ title: "load word" });
  vector = { ...vector, value: "1.5 2.5", count: 2, before: "0.0 0.0" };
  add({ title: "load v0, numbers" });
  const now = { name: "v0", size: 16, count: 2 };
  expect(all("Vectors")).toEqual([
    [{ ...now, value: "0.0 0.0" }],
    [{ ...now, value: "1.5 2.5", was: "0.0 0.0" }],
  ]);
  const sizes = all("Memory")[0]?.map(({ size }) => size);
  expect(sizes).toEqual([24, undefined]);
});

test("a run of long steps ends before the page's limit", () => {
  const { steps, push, add } = machine();
  for (let i = 0n; i < 16n; i++) push(0x123456789abcdefn + i);
  let count = 16;
  for (; !steps.full; count++)
    add({ printed: [{ stream: "stdout", text: "\u0001".repeat(1000) }] });
  expect(count).toBeLessThan(MAX_TRACE_STEPS);
  // None is left out of the trace.
  expect(stepsOf(steps.items(true, [STATE_KIND]))).toHaveLength(count);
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
