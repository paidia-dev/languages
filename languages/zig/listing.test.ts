import { expect, test } from "vitest";
import { air, wasm, zir } from "./listing.ts";
import type { Places } from "./places.ts";
import { Source } from "./source.ts";

const shown = (item: unknown) => (item as { data: { text: string; mappings?: unknown[] } }).data;

test("ZIR without the sizes at its head, AIR for the reader's functions", () => {
  expect(shown(zir("# Source bytes: 10B\n# Tokens: 1\n%0 = extended(struct_decl())\n")).text).toBe(
    "%0 = extended(struct_decl())\n",
  );
  const said = `# Begin Function AIR: debug.print:
  %0 = ret()
# End Function AIR: debug.print
# Begin Function AIR: main.sum__func_2:
# Total AIR+Liveness bytes: 1KiB
  %0 = arg(u8, "a")
# End Function AIR: main.sum__func_2
`;
  expect(air(said).map((item) => shown(item).text)).toEqual(['main.sum:\n  %0 = arg(u8, "a")\n']);
  expect(air("")).toEqual([]);
});

test("the reader's functions as text, each line with the one it comes from", () => {
  const printed = [
    "0\t(module",
    "9\t  (type (;0;) (func (result i32)))",
    "20\t  (func $main.two (;0;) (type 0) (result i32)",
    "22\t    i32.const 1",
    "24\t    i32.const 1",
    "26\t    i32.add",
    "27\t  )",
    "30\t  (func $debug.print (;1;) (type 0)",
    "31\t  )",
    '40\t  (func $"main.a b" (;2;) (type 0)',
    "41\t  )",
    '50\t  (data (;0;) (i32.const 0) "x")',
    "\t)",
  ].join("\n");
  const lines = new Map([
    [22, 2],
    [24, 2],
    [26, 3],
    [27, 3],
  ]);
  const places = {
    offset: (at: number) => {
      const line = lines.get(at);
      return line && { name: "main.two", at: { file: "main.zig", line, column: 1 } };
    },
  } as unknown as Places;
  const [item] = wasm(
    printed,
    places,
    new Source("fn two() i32 {\n    const a = 1;\n    return a + 1;\n}"),
  );
  const { text, mappings } = shown(item);
  expect(text).toBe(
    '(func $main.two (;0;) (type 0) (result i32)\n  i32.const 1\n  i32.const 1\n  i32.add\n)\n\n(func $"main.a b" (;2;) (type 0)\n)\n',
  );
  const range = (line: number, from: number, last: number, to: number) => ({
    start: { line, character: from },
    end: { line: last, character: to },
  });
  expect(mappings).toEqual([
    { from: range(1, 0, 2, 13), to: range(1, 4, 1, 16) },
    { from: range(3, 0, 4, 1), to: range(2, 4, 2, 17) },
  ]);
});
