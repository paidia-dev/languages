import { expect, test } from "vitest";
import type { Place, Places } from "./places.ts";
import { Source } from "./source.ts";
import { Stderr } from "./stderr.ts";

const TEXT = "const std = 0;\nfn inner(n: u8) u8 {\n    return n + 1;\n}";
const inner = (line: number, name = "main.inner"): Place => ({
  name,
  at: { file: "main.zig", line, column: 14 },
});
const SAYS = "Cannot print stack trace: debug info unavailable for target";

/** Writes `pieces` one after the other; gives what was printed, and the last item. */
function written(pieces: string[], calls: Place[], numbered: Place[] = []) {
  let printed = "";
  const places = { calls: () => calls, numbered: (n: number) => numbered[n - 1] };
  const errors = new Stderr(
    (text) => {
      printed += text;
    },
    () => places as unknown as Places,
    new Source(TEXT, { firstLine: 1 }),
  );
  for (const piece of pieces) errors.write(piece, () => "");
  return { printed, last: errors.end(), saysWhy: errors.saysWhy };
}

test("a panic's trace takes the place of the library's words, however they come", () => {
  const text = `before\npanic: integer overflow\n\x1b[2m${SAYS}\n\n\x1b[0m`;
  for (const pieces of [[text], [...text], [text.slice(0, 40), text.slice(40)]]) {
    const { printed, last, saysWhy } = written(pieces, [
      inner(3),
      { name: "main.main" },
      { name: "fmt.format", at: { file: "/lib/std/fmt.zig", line: 7, column: 1 } },
    ]);
    expect(printed).toBe("before\npanic: integer overflow\n");
    expect(saysWhy).toBe(true);
    expect(last).toHaveLength(1);
    expect(last[0]).toMatchObject({
      source: { start: { line: 2, character: 4 }, end: { line: 2, character: 17 } },
    });
    expect((last[0]?.data as { text: string } | undefined)?.text).toBe(
      "main.zig:2:14: in main.inner\n    return n + 1;\n             ^\nin main.main\nstd/fmt.zig:7:1: in fmt.format\n",
    );
  }
});

test("a panic after a line without an end says why the program ended", () => {
  expect(written(["before", "panic: ", "x", `\n${SAYS}\n\n`], [inner(3)]).saysWhy).toBe(true);
  expect(written(["a panic: x\n"], []).saysWhy).toBe(false);
});

test("an error's trace is the numbers' places, and one before a panic's is kept", () => {
  const { printed, last } = written(
    [`error: Mine\n${SAYS} 2 1\n\n`],
    [],
    [inner(3), inner(2, "main.main")],
  );
  expect(printed).toBe("error: Mine\n");
  expect(JSON.stringify(last)).toMatch(
    /main\.zig:1:14: in main\.main.*main\.zig:2:14: in main\.inner/,
  );
  const both = written(
    [`panic: x\nerror return context:\n${SAYS} 1\n\nstack trace:\n${SAYS}\n\n`],
    [inner(3)],
    [inner(2)],
  );
  expect(both.printed).toMatch(
    /^panic: x\nerror return context:\nmain\.zig:1:14: .*\n {4}fn inner.*\n.*\^\n\nstack trace:\n$/,
  );
});

test("a text without an end is shown at once, and a long recursion in part", () => {
  const recursion = (calls: Place[]) => {
    const { printed, last } = written(["How many? ", "2\n", `panic: x\n${SAYS}\n\n`], calls);
    expect(printed).toBe("How many? 2\npanic: x\n");
    return (last[0]?.data as { text: string } | undefined)?.text;
  };
  const one = "main.zig:2:14: in main.inner\n    return n + 1;\n             ^\n";
  expect(recursion([...Array(40).fill(inner(3)), { name: "main.main" }])).toBe(
    `${one}    the same call 39 more times\nin main.main\n`,
  );
  const two = Array(20)
    .fill([inner(3), inner(2)])
    .flat();
  expect(recursion(two)).toMatch(/^(?:main[\s\S]*?\^\n){16}and 24 more calls\n$/);
});
