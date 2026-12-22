import { expect, test } from "vitest";
import { definitions, isCode, oldPointers, passesOf, Source, usesOf, wordAt } from "./text.ts";

const TEXT = `; a * comment, @not %this
%pair = type { i32, ptr }
@s = constant [3 x i8] c"%x\\00"
define i32 @"a b"(i32 %x, ptr noalias %y,
                  i32 %z) #0 {
entry:
  %v = add i32 %x, 1
  br label %entry.2
entry.2: ; the end
  ret i32 %v
}
define void @f(i32 %x) { 
  ret void
}
declare i32 @printf(ptr, ...)
attributes #0 = { nounwind }
`;

test("the names a text defines, a local one with its function", () => {
  expect(definitions(TEXT).map((d) => [d.kind, d.name, d.range.start.line, d.within])).toEqual([
    ["type", "%pair", 1, undefined],
    ["global", "@s", 2, undefined],
    ["function", '@"a b"', 3, undefined],
    ["argument", "%x", 3, [3, 10]],
    ["argument", "%y", 3, [3, 10]],
    ["argument", "%z", 4, [3, 10]],
    ["block", "%entry", 5, [3, 10]],
    ["value", "%v", 6, [3, 10]],
    ["block", "%entry.2", 8, [3, 10]],
    ["function", "@f", 11, undefined],
    ["argument", "%x", 11, [11, 13]],
    ["function", "@printf", 14, undefined],
    ["attributes", "#0", 15, undefined],
  ]);
});

test("the uses of a name: a label's too, not another function's, not in a string", () => {
  const [, , , x] = definitions(TEXT);
  if (!x) throw new Error("no %x");
  expect(usesOf(TEXT, x).map((r) => [r.start.line, r.start.character])).toEqual([
    [3, 22],
    [6, 15],
  ]);
  expect(wordAt(TEXT, { line: 8, character: 3 })?.name).toBe("%entry.2");
  expect(wordAt(TEXT, { line: 0, character: 5 })).toBeUndefined();
  expect(isCode(TEXT, { line: 8, character: 12 })).toBe(false);
  expect(isCode(TEXT, { line: 6, character: 12 })).toBe(true);
});

test("pointer types of old, each with what to write now", () => {
  const found = (text: string) => oldPointers(text).map(({ old, now }) => [old, now]);
  expect(found("%x = load i32, i32* %p ; i8*")).toEqual([["i32*", "ptr"]]);
  expect(found("define void @f([4 x %t]** %p, i8 addrspace(3)* %q)")).toEqual([
    ["[4 x %t]**", "ptr"],
    ["i8 addrspace(3)*", "ptr addrspace(3)"],
  ]);
  // A pointer to a function; and the function's type in a call, where `ptr` would be the result's.
  expect(found("store i32 (i8*)* @g, i32 (i8*)** %p")).toEqual([
    ["i32 (i8*)*", "ptr"],
    ["i32 (i8*)**", "ptr"],
  ]);
  expect(found("call i32 (i8*, ...)* @printf(i8* %s)")).toEqual([
    ["i32 (i8*, ...)*", "i32 (ptr, ...)"],
    ["i8*", "ptr"],
  ]);
});

test("the passes of a RUN line, as LLVM's tests write it", () => {
  expect(passesOf("; RUN: opt < %s -passes='mem2reg,loop(licm)' -S | FileCheck %s")).toBe(
    "mem2reg,loop(licm)",
  );
  expect(passesOf(";RUN: opt -S --passes=gvn %s")).toBe("gvn");
  expect(passesOf("; opt -passes=gvn")).toBeUndefined();
});

test("hidden lines count for LLVM and not for the reader", () => {
  const source = new Source("; hidden\nret é x", 1, "; before");
  expect(source.text).toBe("; before\n; hidden\nret é x\n");
  // The column is in bytes.
  const range = source.range([2, 7, 2, 7]);
  expect(range).toEqual({ start: { line: 1, character: 6 }, end: { line: 1, character: 7 } });
  expect(source.place(2, range)).toBe("main.ll:1:7");
  expect(source.place(1)).toBe("a hidden line");
  expect(source.at(0, 0)).toBeUndefined();
});
