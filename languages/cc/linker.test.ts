import { describe, expect, it } from "vitest";
import { linkerErrors } from "./linker.ts";
import { Source } from "./source.ts";

const SOURCE = new Source(
  "cpp",
  "struct Animal { void speak(); };\nint main() {\n  Animal a;\n  a.speak(); a.speak();\n}\n",
);
const IR = `define hidden i32 @__original_main() #0 !dbg !5 {
  call void @_ZN6Animal5speakEv(ptr noundef %1), !dbg !6
  call void @_ZN6Animal5speakEv(ptr noundef %1), !dbg !7
  ret i32 0, !dbg !7
}
declare void @_ZN6Animal5speakEv(ptr noundef) #1
!1 = !DIFile(filename: "main.cpp", directory: "/")
!5 = distinct !DISubprogram(name: "main", scope: !1, file: !1, line: 2)
!6 = !DILocation(line: 4, column: 5, scope: !5)
!7 = !DILocation(line: 4, column: 16, scope: !5)
`;
const undefinedSymbol = (name: string) => `wasm-ld: error: main.o: undefined symbol: ${name}\n`;

describe("linkerErrors", () => {
  it("shows a missing function once, where the code first calls it", () => {
    const [once, compiler] = ["Animal::speak()", "_ZN6Animal5speakEv"].map(undefinedSymbol);
    expect(linkerErrors(`${once}${once}`, `${compiler}${compiler}`, IR, SOURCE)).toEqual([
      {
        message:
          "undefined symbol: Animal::speak() (declared, but defined neither here nor in the libraries)",
        place: "main.cpp:4:5",
        range: { start: { line: 3, character: 4 }, end: { line: 3, character: 9 } },
      },
    ]);
  });

  it("gives the place in what comes before the document, which has no range there", () => {
    const said = undefinedSymbol("_ZN6Animal5speakEv");
    const before = IR.replace('filename: "main.cpp"', 'filename: "context.h"');
    expect(linkerErrors(said, said, before, SOURCE)).toEqual([
      expect.objectContaining({ place: "context.h:4:5" }),
    ]);
  });

  it("says what is wrong with main, and shows any other error as lld says it", () => {
    const mismatch = `wasm-ld: warning: function signature mismatch: main
>>> defined as (i32, i32, i32) -> i32 in /sysroot/lib/playground/library.a(main.o)
>>> defined as (i32) -> i32 in main.o
`;
    const twice = `wasm-ld: error: duplicate symbol: raise
>>> defined in main.o
>>> defined in /sysroot/lib/wasm32-wasip1/libwasi-emulated-signal.a(signal.c.obj)
`;
    const other = "wasm-ld: warning: function signature mismatch: area\n";
    const said = undefinedSymbol("main") + mismatch + other + twice;
    expect(linkerErrors(said, said, "", SOURCE)).toEqual([
      { message: "there is no function main, where a program starts" },
      { message: "main has one parameter: it takes none, or both `int argc, char *argv[]`" },
      { message: "function signature mismatch: area" },
      {
        message:
          "duplicate symbol: raise\n>>> defined in main.o\n>>> defined in libwasi-emulated-signal.a(signal.c.obj)",
      },
    ]);
  });
});
