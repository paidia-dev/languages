import { expect, test } from "vitest";
import { bodies, Places } from "./places.ts";

const text = (value: string) => [...new TextEncoder().encode(value)];
/** Bytes after their number, which WebAssembly writes 7 bits at a time. */
const sized = (bytes: number[]) => [
  ...(bytes.length < 128 ? [bytes.length] : [(bytes.length & 127) | 128, bytes.length >> 7]),
  ...bytes,
];
const LINES = `0 1 3 14 main.zig\tmain.inner__func_3
1 1 7 5 main.zig\tmain.main
1 4 9 5 main.zig\tmain.main
1 6 2 1 std/debug.zig\tdebug.print
`;
/** One imported function, and two of its own: \`nop nop nop end\` and one of ten bytes. */
const program = new Uint8Array([
  ...[0, 0x61, 0x73, 0x6d, 1, 0, 0, 0],
  ...[1, ...sized([1, 0x60, 0, 0])],
  ...[2, ...sized([1, ...sized(text("a")), ...sized(text("b")), 0, 0])],
  ...[3, ...sized([2, 0, 0])],
  ...[10, ...sized([2, ...sized([0, 1, 1, 1, 0x0b]), ...sized([0, 1, 1, 1, 1, 1, 1, 1, 0x0b])])],
  ...[0, ...sized([...sized(text("playground.lines")), ...text(LINES)])],
]);
const places = new Places(program, new WebAssembly.Module(program));
const [first = 0, second = 0] = bodies(program);
const hex = (n: number) => `0x${n.toString(16)}`;

test("the functions' code is where the module has it", () => {
  expect([program[first], program[first + 4], program[second + 8]]).toEqual([0, 0x0b, 0x0b]);
});

test("the browsers' stacks lead to the lines, without the library's top and what starts a program", () => {
  const chromium = `Error
    at stack (blob:null/1:2:3)
    at main.wasm.debug.defaultPanic (wasm://wasm/main.wasm-0a:wasm-function[2]:${hex(second + 6)})
    at main.wasm.main.inner__func_3 (wasm://wasm/main.wasm-0a:wasm-function[1]:${hex(first + 2)})
    at main.wasm.main.main (wasm://wasm/main.wasm-0a:wasm-function[2]:${hex(second + 5)})
    at main.wasm.start.startWasi (wasm://wasm/main.wasm-0a:wasm-function[2]:0x1)
    at main.wasm._start (wasm://wasm/main.wasm-0a:wasm-function[2]:0x1)`;
  const firefox = `stack@blob:null/1:2:3
debug.defaultPanic@blob:null/1 line 2 > WebAssembly.compile:wasm-function[2]:${hex(second + 6)}
main.inner__func_3@blob:null/1 line 2 > WebAssembly.compile:wasm-function[1]:${hex(first + 2)}
main.main@blob:null/1 line 2 > WebAssembly.compile:wasm-function[2]:${hex(second + 5)}
_start@blob:null/1 line 2 > WebAssembly.compile:wasm-function[2]:0x1`;
  const found = [
    { name: "main.inner", at: { file: "main.zig", line: 3, column: 14 } },
    { name: "main.main", at: { file: "main.zig", line: 9, column: 5 } },
  ];
  expect(places.calls(chromium)).toMatchObject(found);
  expect(places.calls(firefox)).toMatchObject(found);
  const webkit = `stack@
debug.defaultPanic@wasm-function[2]
main.inner__func_3@wasm-function[1]
main.main@wasm-function[2]
_start@wasm-function[2]
@`;
  const before = `stack@
debug.defaultPanic@[wasm code]
<?>.wasm-function[main.inner__func_3]@[wasm code]
main.main@[wasm code]
_start@[wasm code]`;
  for (const stack of [webkit, before])
    expect(places.calls(stack)).toEqual([{ name: "main.inner" }, { name: "main.main" }]);
});

test("a number is a statement's, and an offset the last statement's before it", () => {
  expect(places.numbered(2)?.at?.line).toBe(7);
  expect([places.numbered(0), places.numbered(9)]).toEqual([undefined, undefined]);
  expect(places.offset(second + 3)?.at?.line).toBe(7);
  expect(places.offset(second)).toBeUndefined();
});
