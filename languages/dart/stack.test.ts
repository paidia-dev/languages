import { expect, test } from "vitest";
import { functions, places, reader } from "./stack.ts";

const text = (value: string) => [value.length, ...new TextEncoder().encode(value)];
const section = (id: number, bytes: number[]) => [id, bytes.length, ...bytes];

/** A module of an imported function and four of its own, each of 5 bytes and a length. */
const NAMES = ["imported", "later inner", "later", "main closure at file:///main.dart:3:4", "lib"];
const MODULE = new Uint8Array([
  ...[0, 97, 115, 109, 1, 0, 0, 0],
  ...section(10, [4, ...[1, 2, 3, 4].flatMap(() => [5, 0, 0, 0, 0, 11])]),
  ...section(0, [
    ...text("name"),
    ...section(1, [NAMES.length, ...NAMES.flatMap((name, i) => [i, ...text(name)])]),
  ]),
]);

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const digits = (value: number): string => {
  let rest = value < 0 ? (-value << 1) | 1 : value << 1;
  let out = "";
  do {
    out += DIGITS[(rest & 31) | (rest > 31 ? 32 : 0)];
    rest >>= 5;
  } while (rest > 0);
  return out;
};
/** The text of a map's places, each `[byte, source, line, column]`, or `[byte]` of none. */
const encode = (list: number[][]): string => {
  const before = [0, 0, 0, 0];
  return list
    .map((place) =>
      place
        .map((value, i) => {
          const change = value - (before[i] ?? 0);
          before[i] = value;
          return digits(change);
        })
        .join(""),
    )
    .join(",");
};

// The bodies start at 11, 17, 23 and 29.
const MAP = {
  sources: ["file:///main.dart", "org-dartlang-sdk:///lib/core/list.dart"],
  mappings: encode([
    [11, 0, 0, 2],
    [14, 1, 400, 7],
    [17, 0, 0, 0],
    [23, 0, 2, 3],
    [25],
    [29, 1, 90, 0],
  ]),
};

test("a map's places are read, also one without a source", () => {
  expect(places(MAP.mappings)).toEqual([
    [11, 0, 0, 2],
    [14, 1, 400, 7],
    [17, 0, 0, 0],
    [23, 0, 2, 3],
    [25, -1, 0, 0],
    [29, 1, 90, 0],
  ]);
});

test("a module's functions have their names and bytes, and an imported one no code", () => {
  expect(functions(MODULE)).toEqual([
    undefined,
    { name: "later inner", start: 11, end: 17 },
    { name: "later", start: 17, end: 23 },
    { name: "main closure at file:///main.dart:3:4", start: 23, end: 29 },
    { name: "lib", start: 29, end: 35 },
  ]);
});

const CALLS = [
  { name: "later", uri: "file:///main.dart", line: 1, column: 3 },
  { name: "main.<anonymous closure>", uri: "file:///main.dart", line: 3, column: 4 },
];
const read = reader(
  MODULE,
  () => MAP,
  (uri) => uri.startsWith("file:"),
);

/** The calls of a stack: the function's index and its byte. */
const FRAMES = [
  [4, 30],
  [1, 15],
  [2, 18],
  [3, 24],
] as const;
const place = (index: number, byte: number) => `wasm-function[${index}]:0x${byte.toString(16)}`;

test("Chromium's and Firefox's stacks give the program's lines, without Dart's own calls", () => {
  const chromium = FRAMES.map(
    ([i, byte]) => `    at M.${NAMES[i]} (wasm://wasm/M-1:${place(i, byte)})`,
  );
  expect(read(["Error", ...chromium, "    at blob:x:1:45"].join("\n"))).toEqual(CALLS);
  const firefox = FRAMES.map(
    ([i, byte]) => `@blob:x line 16 > WebAssembly.compile:${place(i, byte)}`,
  );
  const cause = ["f@blob:x:1:45", "setTimeout handler*f@blob:x:1:17", firefox[2]];
  expect(read([...firefox, ...cause].join("\n"))).toEqual(CALLS);
});

test("Safari's stacks give the calls without lines", () => {
  const calls = CALLS.map(({ name, uri }) => ({ name, uri }));
  const now = FRAMES.map(([i]) => `${NAMES[i]}@M:wasm-function[${i}]`);
  const before = FRAMES.map(([i]) => `<?>.wasm-function[${NAMES[i]}]@[wasm code]`);
  for (const stack of [now, before]) expect(read(stack.join("\n"))).toEqual(calls);
});
