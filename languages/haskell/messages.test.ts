import type { TextDocument } from "@paidia/worker";
import { describe, expect, it } from "vitest";
import {
  diagnosticsOf,
  type GhcDiagnostic,
  lineMessage,
  ofDocument,
  programError,
  textMessages,
  toCharacter,
  toColumn,
} from "./messages.ts";

const ERROR = JSON.stringify({
  version: "1.1",
  ghcVersion: "ghc-9.14",
  span: { file: "Main.hs", start: { line: 3, column: 18 }, end: { line: 3, column: 19 } },
  severity: "Error",
  code: 39999,
  message: ["No instance for ‘Num String’", "In the expression: 1"],
  hints: [],
  reason: null,
});

describe("lineMessage", () => {
  it("reads GHC's JSON diagnostic", () => {
    expect(lineMessage(ERROR, "")).toEqual({
      file: "Main.hs",
      severity: "error",
      code: 39999,
      message: "No instance for ‘Num String’\nIn the expression: 1",
      span: { startLine: 3, startColumn: 18, endLine: 3, endColumn: 19 },
    });
  });

  it("reads a character above U+FFFF as the source has it", () => {
    const quoted = (escaped: string, source: string) =>
      lineMessage(`{"version":"1.1","severity":"Error","message":["${escaped}"]}`, source)?.message;
    expect(quoted("\\u00e9\\u1f600 \\u20000\\u10ffff", "é😀 𠀀\u{10ffff}")).toBe(
      "é😀 𠀀\u{10ffff}",
    );
    expect(quoted("\\u103a0a", "\u{103a0}a")).toBe("\u{103a0}a");
    expect(quoted("\\u1f600", "ὠ0")).toBe("ὠ0");
    // A backslash of the source, and what follows it.
    expect(quoted("\\\\u1f600", "\\u1f600 😀")).toBe("\\u1f600");
  });

  it("leaves other lines alone", () => {
    expect(lineMessage("user error (load returned Failed)", "")).toBeUndefined();
    expect(lineMessage('{"version": broken', "")).toBeUndefined();
  });
});

describe("diagnosticsOf", () => {
  it("turns 1-based spans into LSP ranges", () => {
    const parsed = lineMessage(ERROR, "");
    if (!parsed) throw new Error("not parsed");
    const [d] = diagnosticsOf([parsed], "a\nb\nmain = putStrLn (1 + 1)\n");
    expect(d?.range).toEqual({
      start: { line: 2, character: 17 },
      end: { line: 2, character: 18 },
    });
    expect(d?.severity).toBe(1);
    expect(d?.code).toBe("GHC-39999");
  });

  it("marks the word at an empty span, and line 1 for no span", () => {
    const [a, b] = diagnosticsOf(
      [
        {
          severity: "warning",
          message: "w",
          span: { startLine: 1, startColumn: 3, endLine: 1, endColumn: 3 },
        },
        { severity: "error", message: "no main" },
      ],
      "x foo bar\n",
    );
    expect(a?.range.end.character).toBe(5);
    expect(a?.severity).toBe(2);
    expect(b?.range.start).toEqual({ line: 0, character: 0 });
  });
});

describe("a diagnostic's message", () => {
  const message = (rendered: string) => {
    const span = { file: "Main.hs", start: { line: 2, column: 1 }, end: { line: 2, column: 2 } };
    const line = JSON.stringify({ version: "1.1", span, severity: "Error", rendered });
    return diagnosticsOf([lineMessage(line, "") as GhcDiagnostic], "a\nb\n")[0]?.message;
  };

  it.each([
    [
      "an unknown name, on the line of the place",
      "Main.hs:3:13: error: [GHC-88464] Variable not in scope: y\n  |\n3 |   where x = y\n  |             ^\n",
      "Variable not in scope: y\n  |\n3 |   where x = y\n  |             ^",
    ],
    [
      "a parse error, there too",
      "Main.hs:2:19-20: error: [GHC-58481] parse error on input ‘)’\n  |\n2 | main = print (1 +))\n",
      "parse error on input ‘)’\n  |\n2 | main = print (1 +))",
    ],
    [
      "a parse error whose hint makes it several lines",
      "Main.hs:1:1: error: [GHC-58481]\n    parse error (possibly incorrect indentation or mismatched brackets)\n",
      "parse error (possibly incorrect indentation or mismatched brackets)",
    ],
    [
      "a warning over several lines of the code",
      "Main.hs:(3,1)-(4,9): warning: [GHC-62161] [-Wincomplete-patterns]\n    • Pattern match(es) are non-exhaustive\n    • In an equation\n",
      "Pattern match(es) are non-exhaustive\n• In an equation",
    ],
    ["one without a place", "<no location info>: error: [x] is wrong\n", "[x] is wrong"],
  ])("holds GHC's sentence: %s", (_, rendered, expected) => {
    expect(message(rendered)).toBe(expected);
  });
});

describe("the files beside the code", () => {
  const text = "module Main where\nimport qualified Shapes.Square as S\nimport Shapes\n";
  const document = {
    text,
    firstLine: 0,
    codeStart: 0,
    codeEnd: text.length,
    files: [
      { name: "Shapes.hs", text: "" },
      { name: "Shapes/Square.hs", text: "" },
    ],
  } as unknown as TextDocument;
  const at = (file: string, severity: "error" | "warning" = "error") => ({
    severity,
    file,
    message: "wrong",
    span: { startLine: 4, startColumn: 1, endLine: 4, endColumn: 2 },
  });

  it("have their errors where the document imports them", () => {
    const found = ofDocument(
      [at("Shapes.hs"), at("Shapes/Square.hs"), at("Shapes.hs", "warning")],
      document,
    );
    expect(found.map(({ range, message }) => [range.start, message])).toEqual([
      [{ line: 2, character: 7 }, "Shapes.hs:4: wrong"],
      [{ line: 1, character: 17 }, "Shapes/Square.hs:4: wrong"],
    ]);
  });
});

describe("textMessages", () => {
  it("reads the mistakes that GHC says as text", () => {
    const said = [
      "",
      "./Other.hs: error: [GHC-92213]",
      "    Module graph contains a cycle:",
      "      module `A' (./A.hs)",
      "Main.hs:1:8: error: [GHC-58481] parse error on input `3'",
      "",
    ].join("\n");
    expect(textMessages(said)).toEqual([
      {
        severity: "error",
        file: "Other.hs",
        code: 92213,
        message: "Module graph contains a cycle:\n  module `A' (A.hs)",
      },
      {
        severity: "error",
        file: "Main.hs",
        code: 58481,
        message: "parse error on input `3'",
        span: { startLine: 1, startColumn: 8, endLine: 1, endColumn: 8 },
      },
    ]);
  });
  it("leaves a program's own words", () => {
    expect(textMessages("Main.hs: no\n  such thing")).toEqual([]);
    expect(textMessages("")).toEqual([]);
  });
});

describe("programError", () => {
  it("unwraps GHC's panic report of an uncaught exception", () => {
    const panic =
      "panic! (the 'impossible' happened)\n  GHC version 9.14.0.20251031:\n\tboom\n\nHasCallStack backtrace:\n  error, called at x\n\n\nPlease report this as a GHC bug:  https://www.haskell.org/ghc/reportabug\n";
    expect(programError(panic)).toBe("boom\n\nHasCallStack backtrace:\n  error, called at x");
  });

  it("keeps any other text", () => {
    expect(programError("hello\n")).toBe("hello\n");
  });
});

describe("columns", () => {
  it("counts GHC's code points as UTF-16 units, and back", () => {
    const line = 'x = "😀" ++ y';
    // GHC: the `y` is at column 12 (from 1), 11 from 0; one code point is two units.
    expect(toCharacter(line, 11)).toBe(12);
    expect(toColumn(line, 12)).toBe(11);
    expect(toCharacter(line, 3)).toBe(3);
  });

  it("advances a tab to the next multiple of 8", () => {
    expect(toCharacter("\tx", 8)).toBe(1);
    expect(toColumn("\tx", 1)).toBe(8);
    expect(toColumn("ab\tx", 3)).toBe(8);
  });

  it("goes past the line's end by the excess", () => {
    expect(toCharacter("ab", 5)).toBe(5);
    expect(toColumn("ab", 5)).toBe(5);
  });

  it("places a diagnostic after an astral character", () => {
    const span = { startLine: 1, startColumn: 12, endLine: 1, endColumn: 13 };
    const [d] = diagnosticsOf([{ severity: "error", message: "m", span }], 'x = "😀" ++ y');
    expect(d?.range).toEqual({
      start: { line: 0, character: 12 },
      end: { line: 0, character: 13 },
    });
  });
});
