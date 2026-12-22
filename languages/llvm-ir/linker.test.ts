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
  expect(linkerErrors(SAID, new Source(TEXT), false).map((e) => [e.place, e.message])).toEqual([
    ["main.ll:1:14", "nothing defines `@lost`: neither the text nor the C library."],
    [
      "main.ll:2:13",
      "the C library has `@puts` with other types than `i32 @puts(i64)`. In WebAssembly's words, where a pointer is an i32, its type is `(i32) -> i32`. A `long` and a `size_t` are an i32 for this text's machine.",
    ],
  ]);
});

test("what the text does not call itself", () => {
  const said = `wasm-ld: error: main.o: undefined symbol: __printf_chk
wasm-ld: error: main.o: undefined symbol: _ZN4core9panicking5panic17h0123456789abcdefE
wasm-ld: error: main.o: undefined symbol: roundevenl
wasm-ld: error: /wide/libc.a(rename.o): undefined symbol: __syscall_renameat
`;
  const text = "declare i32 @rename(ptr, ptr)\ndeclare i32 @__printf_chk(i32, ptr, ...)";
  expect(linkerErrors(said, new Source(text), true).map((e) => [e.place, e.message])).toEqual([
    [
      "main.ll:2:13",
      "nothing defines `@__printf_chk`: neither the text nor the C library. clang writes it with `-D_FORTIFY_SOURCE`: compile with `-U_FORTIFY_SOURCE`.",
    ],
    [
      "",
      "nothing defines `@_ZN4core9panicking5panic17h0123456789abcdefE`: neither the text nor the C library. It is of Rust's library.",
    ],
    [
      "",
      "nothing defines `@roundevenl`: neither the text nor the C library. LLVM makes a call of it for an instruction of the text.",
    ],
    [
      "main.ll:1:13",
      "the C library's `rename` asks the system for something that a program does not have here (`renameat`).",
    ],
  ]);
});
