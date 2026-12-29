import type { State, StateCell } from "@paidia/protocol";
import { expect, test } from "vitest";
import type { Step } from "./reader.ts";
import { stepsOf } from "./steps.ts";
import { Source } from "./text.ts";

const TEXT = `@table = global [2 x i32] zeroinitializer
define i32 @twice(i32 %n) {
  %room = alloca i32
  store i32 %n, ptr %room
  %half = load i32, ptr %room
  store i32 7, ptr @table
  ret i32 %half
}
define i32 @main() {
  %new = call ptr @malloc(i64 8)
  %next = getelementptr i32, ptr %new, i32 1
  store i32 5, ptr %next
  %r = call i32 @twice(i32 5)
  %v = insertelement <2 x i32> <i32 1, i32 2>, i32 %r, i32 0
  %c = icmp eq i32 %r, 5
  call void @free(ptr %new)
  br i1 %c, label %end, label %end
end:
  ret i32 0
}
`;
const lineOf = (code: string) => TEXT.split("\n").findIndex((line) => line.trim().startsWith(code));
const steps = (...all: [of: string, code: string, value?: string][]): Step[] =>
  all.map(([of, code, value = ""], i) => [i + 1, lineOf(code), of, value]);

/** A step's state on a line for each group: `%n 5<4` was 4, `!` is new, `→` leads somewhere. */
function read(item: ReturnType<typeof stepsOf>) {
  const cell = ({ name, value, was, to, note, section, count, unused }: StateCell) =>
    `${section ? `${section}: ` : ""}${name}=${count ? `<${value}>` : value}${was === undefined ? "" : was === null ? "!" : `<${was}`}${to ? ` →${to.name}` : note ? ` (${note})` : ""}${unused ? " unused" : ""}`;
  const { steps } = item.data as { steps: { title: string; items: { data: unknown }[] }[] };
  return steps.map(({ items }) =>
    items
      .map(({ data }) =>
        typeof data === "string"
          ? data
          : (data as State).groups.map(({ cells }) => cells.map(cell).join(", ")).join(" | "),
      )
      .join(" "),
  );
}

test("the values of each call, what lies in memory, and what points there", () => {
  const first = steps(
    ["main", "%new =", "ptr 0x40 [new]"],
    ["main", "%next =", "ptr 0x44 [new + 4]"],
    ["main", "store i32 5"],
    ["main", "%r =", "calls @twice(i32 5)"],
    ["twice", "%room =", "ptr 0x80 [room]"],
    ["twice", "store i32 %n"],
    ["twice", "%half =", "i32 5"],
    ["twice", "store i32 7"],
    ["twice", "ret i32 %half"],
    ["main", "%r =", "i32 5"],
    ["main", "%v =", "{ i32 5, i32 2 }"],
    ["main", "%c =", "T"],
    ["main", "call void @free"],
    ["main", "br i1 %c", "to %end"],
  );
  const item = stepsOf(new Source(TEXT), { kind: "ended", first, steps: 20, hidden: 6 });
  expect(item.data).not.toHaveProperty("more");
  const main = "%new=0x40 (new), %next=0x44 →0x44 new+4";
  expect(read(item)).toEqual([
    "%new=0x40! (new)",
    "%new=0x40 (new), %next=0x44! (new+4)",
    `${main} | 0x44 new+4=5!`,
    `@twice: %n=5!, @main: ${main} | 0x44 new+4=5`,
    `@twice: %n=5, %room=0x80! →0x80 room, @main: ${main} | 0x44 new+4=5, 0x80 room=undef! unused`,
    `@twice: %n=5, %room=0x80 →0x80 room, @main: ${main} | 0x44 new+4=5, 0x80 room=5<undef`,
    `@twice: %n=5, %room=0x80 →0x80 room, %half=5!, @main: ${main} | 0x44 new+4=5, 0x80 room=5`,
    `@twice: %n=5, %room=0x80 →0x80 room, %half=5, @main: ${main} | 0x44 new+4=5, 0x80 room=5, @table=7!`,
    `${main} | 0x44 new+4=5, @table=7`,
    `${main}, %r=5! | 0x44 new+4=5, @table=7`,
    `${main}, %r=5, %v=<5 2>! | 0x44 new+4=5, @table=7`,
    `${main}, %r=5, %v=<5 2>, %c=true! | 0x44 new+4=5, @table=7`,
    "%new=0x40 (new), %next=0x44 (new+4), %r=5, %v=<5 2>, %c=true | @table=7",
    "%new=0x40 (new), %next=0x44 (new+4), %r=5, %v=<5 2>, %c=true | @table=7 Goes on at %end.",
  ]);
  expect(stepsOf(new Source(TEXT), { kind: "ended", first, steps: 21 }).data).toMatchObject({
    more: true,
  });
});

test("numbers as one writes them", () => {
  const values = [
    ["double 3.500000e+00", "3.5"],
    ["double 0x3FD3333333333334", "0.30000000000000004"],
    ["float 0x3FB99999A0000000", "0.1"],
    ["double -Inf", "-inf"],
    ["x86_fp80 0x3FFD99999A0000000000", "0x3FFD99999A0000000000"],
    ["i8 -1", "-1"],
    ["poison", "poison"],
    ["ptr 0x0 [nullary]", "null"],
    ["{ float 1.000000e+00, float 2.500000e+00 }", "1 2.5"],
    ["{ i32 1, { i32 2, i32 3 } }", "{ i32 1, { i32 2, i32 3 } }"],
  ] as const;
  const first = steps(
    ...values.map(([value]) => ["main", "%r =", value] as [string, string, string]),
  );
  const { data } = stepsOf(new Source(TEXT), { kind: "ended", first, steps: first.length });
  const { steps: all } = data as { steps: { items: { data: State }[] }[] };
  const shown = all.map(({ items }) => items[0]?.data.groups[0]?.cells[0]?.value);
  expect(shown).toEqual(values.map(([, value]) => value));
});
