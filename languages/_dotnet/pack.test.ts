import { expect, it } from "vitest";
import { pack, unpack } from "./pack.ts";
import { shared } from "./pack-files.ts";

/** A file of so many bytes, its name as long as told. */
const file = (name: string, length: number): [string, Uint8Array] => [
  name,
  Uint8Array.from({ length }, (_, at) => at % 251),
];

it("gives back the files it packed, as a module WebAssembly accepts", () => {
  // Sizes where the module's own numbers get another byte.
  const sizes = [0, 1, 126, 127, 128, 16_383, 16_384, 2_097_152];
  const files = [
    ...sizes.map((size) => file(`${size}.dll`, size)),
    file("", 3),
    file("é ü 語.dll", 5),
    file("n".repeat(200), 7),
  ];
  const module = pack(files);
  expect(WebAssembly.validate(module as BufferSource)).toBe(true);
  expect([...unpack(module)]).toEqual(files);
  expect([...unpack(pack([]))]).toEqual([]);
});

it("refuses a module with code", () => {
  expect(() => unpack(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0, 1, 1, 0))).toThrow(/not a pack/);
});

it("shares files out by size, in as many packs as they need, whatever their order", () => {
  const files = [file("a", 10), file("b", 50), file("c", 30), file("d", 15)];
  const got = (most: number, given = files) =>
    shared(given, most).map((group) => group.map(([name]) => name));
  expect(got(55)).toEqual([["b"], ["a", "c", "d"]]);
  expect(got(55, files.toReversed())).toEqual(got(55));
  expect(got(54)).toEqual([["b"], ["c"], ["a", "d"]]);
  expect(got(45)).toEqual([["b"], ["c"], ["a", "d"]]);
  expect(got(200)).toEqual([["a", "b", "c", "d"]]);
  expect(got(20, [])).toEqual([[]]);
});
