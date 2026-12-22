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

  it("says that a program has no main, and shows any other error as lld says it", () => {
    const said = `${undefinedSymbol("main")}wasm-ld: error: unknown file type: main.o\n`;
    expect(linkerErrors(said, said, "", SOURCE)).toEqual([
      { message: "there is no function main, where a program starts" },
      { message: "unknown file type: main.o" },
    ]);
  });
});
