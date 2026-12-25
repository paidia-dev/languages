import { describe, expect, it } from "vitest";
import { haskellString, parseResult, toMessage, withoutModule } from "./messages.ts";

describe("haskellString", () => {
  it("reads a literal as Haskell's show writes it", () => {
    expect(haskellString('"a\\nb\\"c\\\\"', 0)).toEqual(['a\nb"c\\', 11]);
  });

  it("reads numeric and named escapes, and the empty escape", () => {
    expect(haskellString('"\\955x\\SOH\\SO\\&H\\x41"', 0)[0]).toBe("λx\x01\x0eHA");
  });

  it("rejects an unterminated literal", () => {
    expect(() => haskellString('"abc', 0)).toThrow();
  });
});

describe("parseResult", () => {
  it("reads success", () => {
    expect(parseResult('{"success": true}')).toEqual({ success: true, errors: [] });
  });

  it("reads each error of a failure", () => {
    const line = '{"success": false, "errors": ["a(1,2): oops\\n  more","b"]}';
    expect(parseResult(line)).toEqual({ success: false, errors: ["a(1,2): oops\n  more", "b"] });
  });

  it("takes no line as a failure", () => {
    expect(parseResult("")).toEqual({ success: false, errors: [] });
  });
});

describe("toMessage", () => {
  const file = "main.kk";

  it("reads a position and its text", () => {
    expect(toMessage(`${file}(2,15): type error: types do not match`, file)).toEqual({
      line: 2,
      column: 15,
      severity: "error",
      message: "type error: types do not match",
    });
  });

  it("reads a span on one line, and over lines", () => {
    expect(toMessage(`${file}(2,15-19): parse error: x`, file)).toMatchObject({
      endLine: 2,
      endColumn: 19,
    });
    expect(toMessage(`${file}(2,15)-(3,4): parse error: x`, file)).toMatchObject({
      endLine: 3,
      endColumn: 4,
    });
  });

  it("tells a warning from an error", () => {
    expect(toMessage(`${file}(1,1): warning: unused`, file)).toMatchObject({
      severity: "warning",
      message: "unused",
    });
  });

  it("gives line 0 to a message about another file", () => {
    expect(toMessage("std/core.kk(3,4): error: x", file)).toMatchObject({ line: 0, column: 0 });
  });
});

describe("withoutModule", () => {
  it("blanks a module declaration and keeps positions", () => {
    const code = "module demo/main\n\nfun main()\n  ()\n";
    const stripped = withoutModule(code);
    expect(stripped).toHaveLength(code.length);
    expect(stripped.trim().startsWith("fun main()")).toBe(true);
  });

  it("leaves a program with no declaration, and one whose comment says module", () => {
    expect(withoutModule("fun main()\n  ()\n")).toBe("fun main()\n  ()\n");
    expect(withoutModule("// module x\nfun main()\n  ()\n")).toBe(
      "// module x\nfun main()\n  ()\n",
    );
  });
});
