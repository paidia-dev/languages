import { describe, expect, test } from "vitest";
import { diagnostics, headline, parseReports, rangeOf } from "./messages.ts";

const MAIN = "/app/main.php";
const record = (numbers: string, file: string, message: string) =>
  `${numbers}\x1f${file}\x1f${message}\x1e`;

describe("PHP's reports", () => {
  test("records with and without a token", () => {
    const text =
      record("4 2 9 3", MAIN, "syntax error") + record("2 7 -1 -1", "/app/b.php", "a\nb");
    expect(parseReports(text)).toEqual([
      { type: 4, line: 2, token: { start: 9, length: 3 }, file: MAIN, message: "syntax error" },
      { type: 2, line: 7, file: "/app/b.php", message: "a\nb" },
    ]);
    expect(parseReports("")).toEqual([]);
  });

  test("a token's bytes become columns", () => {
    const text = "<?php\necho 'é😀' foo;\n";
    const start = new TextEncoder().encode("<?php\necho 'é😀' ").length;
    const report = { type: 4, line: 2, token: { start, length: 3 }, file: MAIN, message: "" };
    expect(rangeOf(text, report)).toEqual({
      start: { line: 1, character: 11 },
      end: { line: 1, character: 14 },
    });
  });

  test("a token that begins above the line PHP names gives that line", () => {
    const text = "<?php\n$x = <<<A\n   a\n b\n  A;\n";
    const report = { type: 4, line: 4, token: { start: 11, length: 7 }, file: MAIN, message: "" };
    expect(rangeOf(text, report)).toEqual({
      start: { line: 3, character: 1 },
      end: { line: 3, character: 2 },
    });
  });

  test("the end of the text is the last line with code", () => {
    const text = "<?php\n  f(\n\n";
    const report = { type: 4, line: 4, token: { start: 12, length: 0 }, file: MAIN, message: "" };
    expect(rangeOf(text, report)).toEqual({
      start: { line: 1, character: 2 },
      end: { line: 1, character: 4 },
    });
  });

  test("without a token, the code of the line; a line that is not there is the last", () => {
    const report = { type: 2, line: 2, file: MAIN, message: "" };
    expect(rangeOf("<?php\n\techo $a; \n", report)).toEqual({
      start: { line: 1, character: 1 },
      end: { line: 1, character: 9 },
    });
    expect(rangeOf("<?php", { ...report, line: 9 }).start.line).toBe(0);
  });

  test("severities, and only the program's own file", () => {
    const report = (type: number, file = MAIN) => ({ type, line: 1, file, message: "m" });
    const shown = diagnostics("<?php", MAIN, [
      report(1),
      report(2),
      report(8192),
      report(1, "/app/other.php"),
    ]);
    expect(shown.map((d) => d.severity)).toEqual([1, 2, 3]);
  });

  test("an uncaught exception's message, without place and stack", () => {
    const uncaught =
      "Uncaught Error: no in /app/x in /app/main.php:3\nStack trace:\n#0 {main}\n  thrown";
    expect(headline(uncaught)).toBe("Uncaught Error: no in /app/x");
    expect(headline("Undefined variable $a")).toBe("Undefined variable $a");
  });
});
