import { describe, expect, it } from "vitest";
import { instructionLines, syntaxError, uncaught } from "./messages.ts";

const range = (line: number, start: number, end: number) => ({
  start: { line, character: start },
  end: { line, character: end },
});

describe("uncaught", () => {
  const program = "def f(xs)\n  xs.summ + 1\nend\n";

  it("takes the columns Ruby found, else the line's code", () => {
    expect(uncaught("2\n4\n9\nundefined method 'summ'\nDid you mean?  sum", program)).toEqual({
      range: range(1, 4, 9),
      message: "undefined method 'summ'\nDid you mean?  sum",
    });
    expect(uncaught("2\n-1\n-1\nboom", program)?.range).toEqual(range(1, 2, 13));
  });

  it("gives nothing for a line the program does not have", () => {
    expect(uncaught("9\n-1\n-1\nboom", program)).toBeUndefined();
    expect(uncaught("", program)).toBeUndefined();
  });
});

describe("syntaxError", () => {
  const printed = [
    "main.rb: main.rb:7: syntax errors found (SyntaxError)",
    "> 1 | def greet(name)",
    "    | ^~~ expected an `end` to close the `def` statement",
    '  2 |   puts "Hello"',
    "",
  ].join("\n");

  it("takes the first marked line and its error", () => {
    expect(syntaxError(printed, 'def greet(name)\n  puts "Hello"\n')).toEqual({
      range: range(0, 0, 3),
      message: "expected an `end` to close the `def` statement",
    });
  });

  it("takes the whole line's code where a terminal's columns are not the editor's", () => {
    const wide = 'puts "日本" + \n';
    const error = `main.rb:1: syntax error found (SyntaxError)\n> 1 | ${wide}    |              ^ unexpected end-of-input\n`;
    expect(syntaxError(error, wide)?.range).toEqual(range(0, 0, 11));
  });

  it("leaves other output alone", () => {
    expect(syntaxError("main.rb:1:in '<main>': boom (RuntimeError)", "raise 'boom'")).toBe(
      undefined,
    );
  });
});

it("instructionLines gives each instruction the line Ruby last named", () => {
  const listing = [
    "== disasm: #<ISeq:<compiled>@main.rb:1 (1,0)-(2,6)>",
    "local table (size: 1, argc: 0)",
    "0000 putobject_INT2FIX_1_                                             (   1)[Li]",
    "0001 setlocal_WC_0                          x@0",
    "0003 putself                                                          (   2)[Li]",
    "",
    "== disasm: #<ISeq:block in <compiled>@main.rb:3 (3,9)-(3,20)>",
    "0000 putself                                                          (   3)[LiBc]",
  ].join("\n");
  expect(instructionLines(listing)).toEqual([
    { line: 2, source: 0 },
    { line: 3, source: 0 },
    { line: 4, source: 1 },
    { line: 7, source: 2 },
  ]);
});
