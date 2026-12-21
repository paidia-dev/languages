import { describe, expect, it } from "vitest";
import { Source, splitHead } from "./source.ts";

describe("Source", () => {
  it("is the document as it is where nothing is hidden", () => {
    const source = new Source("c", "int a;\r\nint é = b;\n");
    expect(source.text).toBe("int a;\r\nint é = b;\n");
    // clang counts bytes: `é` has two.
    expect(source.position("main.c", 2, 10)).toEqual({ line: 1, character: 8 });
    expect(source.place({ line: 1, character: 8 })).toEqual({ line: 2, column: 10 });
    expect(source.position("/sysroot/include/stdio.h", 2, 1)).toBeUndefined();
  });

  it("counts the reader's lines from the first one, and finds hidden ones", () => {
    const source = new Source("cpp", "int hidden;\nint shown = 1;\n", 1, "int before;");
    expect(source.text).toBe(
      [
        '#line 1 "context.h"',
        "int before;",
        '#line 1 "prelude.h"',
        "int hidden;",
        '#line 1 "main.cpp"',
        "int shown = 1;",
        "",
      ].join("\n"),
    );
    expect(source.position("main.cpp", 1, 5)).toEqual({ line: 1, character: 4 });
    expect(source.position("prelude.h", 1, 5)).toEqual({ line: 0, character: 4 });
    expect(source.position("context.h", 1, 5)).toBeUndefined();
    // The same place by its line in the whole text.
    expect(source.inText("main.cpp", 6, 5)).toEqual({ line: 1, character: 4 });
  });

  it("finds the token at a place", () => {
    const source = new Source("c", 'puts("a \\"b\\"") + x1;');
    const token = (character: number) => source.token({ line: 0, character }).end.character;
    expect([token(0), token(5), token(16), token(18)]).toEqual([4, 14, 17, 20]);
  });
});

describe("splitHead", () => {
  const head = (text: string) => splitHead(text).head;

  it("is the lines of directives, comments and blanks before the first other one", () => {
    const text = "// A program.\n\n#include <vector>\n/* two\n lines */\n#define N \\\n  3\n";
    expect(head(`${text}int main() {}\n#include <map>\n`)).toBe(text);
  });

  it("does not end inside an #if", () => {
    expect(head("#include <map>\n#ifdef A\n#include <set>\nint a;\n#endif\n")).toBe(
      "#include <map>\n",
    );
  });

  it("leaves the lines after it their numbers", () => {
    const text = '#line 1 "prelude.h"\n#include <map>\n#line 1 "main.cpp"\n// A\nint a;\n';
    expect(splitHead(text).rest).toBe('#line 1 "prelude.h"\n\n#line 1 "main.cpp"\n\nint a;\n');
  });

  it("is nothing without an #include", () => {
    expect(head("#define A 1\nint main() {}\n")).toBe("");
  });
});
