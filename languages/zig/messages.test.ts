import { expect, test } from "vitest";
import { diagnostics, messages, said } from "./messages.ts";
import { Source } from "./source.ts";

const range = (line: number, from: number, to: number) => ({
  start: { line, character: from },
  end: { line, character: to },
});

test("each error has its place, its underline's length and its notes", () => {
  const source = new Source("const std = 0;\npub fn main() void {\n    var x: u8 = 300;\n}", {
    firstLine: 1,
  });
  const found = messages(
    `main.zig:3:17: error: type 'u8' cannot represent integer value '300'
    var x: u8 = 300;
                ^~~
main.zig:3:9: error: local variable is never mutated
    var x: u8 = 300;
        ^
main.zig:3:9: note: consider using 'const'
`,
    source,
  );
  expect(diagnostics(found, source, "playground:///a.zig")).toEqual([
    {
      range: range(2, 16, 19),
      severity: 1,
      source: "zig",
      message: "type 'u8' cannot represent integer value '300'",
      relatedInformation: [],
    },
    {
      range: range(2, 8, 9),
      severity: 1,
      source: "zig",
      message: "local variable is never mutated",
      relatedInformation: [
        {
          location: { uri: "playground:///a.zig", range: range(2, 8, 9) },
          message: "consider using 'const'",
        },
      ],
    },
  ]);
  expect(found[0]?.text).toBe(
    "main.zig:2:17: error: type 'u8' cannot represent integer value '300'\n    var x: u8 = 300;\n                ^~~\n",
  );
});

test("words of more than one line, and an underline that starts before the place", () => {
  const source = new Source("const a: *u8 = &b + 1;");
  const [found] = messages(
    `main.zig:1:19: error: expected type '*u8', found '*const u8'
                      cast discards const qualifier
const a: *u8 = &b + 1;
               ~~~^~~
main.zig:1:1: note: a note
                    of two lines

`,
    source,
  );
  expect(found?.message).toBe(
    "expected type '*u8', found '*const u8'\ncast discards const qualifier",
  );
  expect(found?.range).toEqual(range(0, 15, 21));
  expect(found?.notes).toEqual([{ message: "a note\nof two lines", range: range(0, 0, 1) }]);
});

test("an error in the library stands where the reader's code leads to it", () => {
  const source = new Source('const std = 0;\n\n    std.debug.print("{d}", .{"a"});');
  const [found] = messages(
    `/lib/std/Io/Writer.zig:1200:5: error: invalid format string 'd' for type 'string'
    @compileError("");
    ^~~~~~~~~~~~~~~~~
referenced by:
    print__func_1: /lib/std/debug.zig:300:9
    main: main.zig:3:20
    callMain: /lib/std/start.zig:700:22
    3 reference(s) hidden; use '-freference-trace=9' to see all references

`,
    source,
  );
  expect(found?.range).toEqual(range(2, 4, 19));
  expect(found?.message).toBe(
    "std/Io/Writer.zig:1200: invalid format string 'd' for type 'string'",
  );
  expect(found?.text).toMatch(
    /\nreferenced by:\n {4}print: std\/debug\.zig:300:9\n {4}main: main\.zig:3:20\n$/,
  );
});

test("an error in a file beside the code is where the code names it", () => {
  const source = new Source('const a = @import("a.zig");', {
    files: [{ name: "a.zig", text: "x" }],
  });
  const [found] = messages("a.zig:1:1: error: expected ',' after field\nx\n^\n", source);
  expect([found?.message, found?.range]).toEqual([
    "a.zig:1: expected ',' after field",
    range(0, 18, 25),
  ]);
});

test("a compiler that stops says why", () => {
  const source = new Source("");
  const [found] = said(
    {
      ok: false,
      stdout: "",
      stderr: "panic: TODO: inline assembly\n",
      stopped: "it stopped",
    },
    source,
  );
  expect(found?.message).toBe("Zig cannot compile this program: TODO: inline assembly");
});
