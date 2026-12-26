import { describe, expect, test } from "vitest";
import {
  LINE_BREAK,
  locate,
  programLines,
  syntaxRange,
  tidyListing,
  tidyTraceback,
} from "./messages.ts";

describe("error messages", () => {
  test("a message names its line, 0-based", () => {
    expect(locate("main.lua:3: unexpected symbol near '='")).toEqual({
      line: 2,
      message: "unexpected symbol near '='",
    });
    expect(locate("main.lua:2: boom\nstack traceback:\n\t[C]: in ?")?.message).toBe("boom");
    expect(locate("not enough memory")).toBeUndefined();
  });

  test("an error in a library is at the program's line, and a missing module's says what there is", () => {
    const trace =
      "\nstack traceback:\n\t[C]: in ?\n\tmine.lua:4: in f\n\tmain.lua:3: in main chunk";
    expect(locate(`mine.lua:4: boom${trace}`)).toEqual({ line: 2, message: "mine.lua:4: boom" });
    expect(
      locate(
        `main.lua:1: module 'x' not found:\n\tno field package.preload['x']\n\tthis playground has mine${trace}`,
      ),
    ).toEqual({ line: 0, message: "module 'x' not found: this playground has mine" });
  });

  test("a token that occurs once on its line is the range", () => {
    const text = "local x = 1\nx = = 2\nlocal y = 3";
    expect(syntaxRange(text, { line: 1, message: "unexpected symbol near '='" })).toEqual({
      start: { line: 1, character: 0 },
      end: { line: 1, character: 7 },
    });
    const once = "if x then\n  y = 3 4\nend";
    expect(syntaxRange(once, { line: 1, message: "'end' expected near '4'" })).toEqual({
      start: { line: 1, character: 8 },
      end: { line: 1, character: 9 },
    });
  });

  test("the end of the text is the last line with code", () => {
    const text = "for i = 1, 3 do\n  print(i)\n";
    expect(
      syntaxRange(text, {
        line: 2,
        message: "'end' expected (to close 'for' at line 1) near <eof>",
      }),
    ).toEqual({ start: { line: 1, character: 2 }, end: { line: 1, character: 10 } });
  });

  test("a traceback loses the host's frames", () => {
    const raw =
      "mine.lua:1: unexpected symbol\nstack traceback:\n\t[C]: in upvalue 'error'\n\tprelude:25: in function <prelude:18>\n\t[C]: in global 'require'\n\tmain.lua:1: in main chunk\n\t[C]: in ?";
    expect(tidyTraceback(raw)).toBe(
      "mine.lua:1: unexpected symbol\nstack traceback:\n\t[C]: in global 'require'\n\tmain.lua:1: in main chunk",
    );
  });

  test("the program's own error call stays in its traceback", () => {
    const raw =
      "main.lua:2: x\nstack traceback:\n\t[C]: in global 'error'\n\tmain.lua:2: in main chunk\n\t[C]: in ?";
    expect(tidyTraceback(raw)).toBe(
      "main.lua:2: x\nstack traceback:\n\t[C]: in global 'error'\n\tmain.lua:2: in main chunk",
    );
  });

  test("line numbers count from the program, not from the context before it", () => {
    const raw = "main.lua:5: boom\nstack traceback:\n\tmain.lua:5: in main chunk";
    expect(programLines(raw, 0)).toBe(raw);
    expect(programLines(raw, 3)).toBe(
      "main.lua:2: boom\nstack traceback:\n\tmain.lua:2: in main chunk",
    );
    expect(programLines("main.lua:2: boom", 3)).toBe("setup:2: boom");
  });

  test("Lua's line breaks include the pair of a newline and a carriage return", () => {
    expect("a\n\rb\r\nc\rd\ne".split(LINE_BREAK)).toEqual(["a", "b", "c", "d", "e"]);
  });
});

describe("a bytecode listing", () => {
  const raw =
    "\nmain <main.lua:0,0> (2 instructions at 0x10a8e8)\n0+ params\n\t1\t[1]\tVARARGPREP\t0\n\t2\t[3]\tRETURN   \t0 1 1\nconstants (0) for 0x10a8e8:\n";
  const listing = tidyListing(raw);

  test("has no addresses", () => {
    expect(listing.text).not.toMatch(/0x/);
    expect(listing.text.startsWith("main <main.lua:0,0> (2 instructions)")).toBe(true);
  });

  test("links each instruction to its source line", () => {
    expect(listing.lines).toEqual([
      { line: 2, source: 0 },
      { line: 3, source: 2 },
    ]);
  });
});
