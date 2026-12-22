import { expect, test } from "vitest";
import { linkerErrors } from "./linker.ts";
import { Source } from "./text.ts";

const TEXT = `declare void @lost(i32)
declare i32 @puts(i64)
define i32 @main() {
  call void @lost(i32 1)
  call void @lost(i32 2)
  ret i32 0
}`;
/** lld's own text. */
const SAID = `wasm-ld: error: main.o: undefined symbol: lost
wasm-ld: error: main.o: undefined symbol: lost
wasm-ld: warning: function signature mismatch: puts
>>> defined as (i64) -> i32 in main.o
>>> defined as (i32) -> i32 in /sysroot/lib/wasm32-wasip1/libc.a(puts.o)
`;

test("each name once, at its declaration", () => {
  expect(linkerErrors(SAID, new Source(TEXT), true).map((e) => [e.place, e.message])).toEqual([
    ["main.ll:1:14", "nothing defines `@lost`: neither the text nor the C library."],
    [
      "main.ll:2:13",
      "the C library has `@puts` with other types than `i32 @puts(i64)`. In WebAssembly's words, where a pointer is an i32, its type is `(i32) -> i32`. A `long` and a `size_t` are an i32 here.",
    ],
  ]);
});
