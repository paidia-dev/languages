import { expect, test } from "vitest";
import { available, type Library } from "./libraries.ts";
import { pack, unpack } from "./pack.ts";

const library = (name: string, modules: string[]): Library => ({
  name,
  modules,
  bytes: 0,
  compressed: 0,
  files: [],
});

test("a message lists the modules, or the libraries of many, or the first of very many", () => {
  expect(available([])).toBe("");
  expect(
    available([library("preact", ["preact", "preact/hooks"]), library("mine", ["mine"])]),
  ).toBe("preact, preact/hooks, mine");
  const many = Array.from({ length: 20 }, (_, i) => `m${i}`);
  expect(available([library("big", many), library("mine", ["mine"])])).toBe("big, mine");
  expect(available(many.map((name) => library(name, [name])))).toMatch(/^m0, .*, m11 and 8 more$/);
});

test("a pack gives back its files, also as a view into something larger", () => {
  const files: [string, Uint8Array][] = [
    ["a/é.vo", new Uint8Array([1, 2, 3])],
    ["empty", new Uint8Array()],
    ["b", new Uint8Array([255])],
  ];
  const packed = pack(files);
  const larger = new Uint8Array(packed.length + 7);
  larger.set(packed, 5);
  for (const whole of [packed, larger.subarray(5, 5 + packed.length)])
    expect([...unpack(whole)].map(([path, data]) => [path, [...data]])).toEqual(
      files.map(([path, data]) => [path, [...data]]),
    );
});
