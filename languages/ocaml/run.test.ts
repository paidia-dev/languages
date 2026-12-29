import { describe, expect, it } from "vitest";
import {
  execute,
  lspPosition,
  type PhraseReport,
  type Toplevel,
  type Verdict,
  worded,
} from "./run.ts";

const phrase = (over: Partial<PhraseReport>): PhraseReport => ({
  part: "code",
  printed: "",
  stdout: "",
  stderr: "",
  ok: true,
  line: 1,
  column: 0,
  endLine: 1,
  endColumn: 0,
  diagnostics: [],
  ...over,
});

/** A document. */
const D = { text: "D", firstLine: 0 };

/** A toplevel that reports `phrases` and answers `verdicts`. */
const fake = (phrases: PhraseReport[], verdicts: Verdict[] | null) =>
  ({
    run: (_code, _tests, onPhrase) => {
      for (const p of phrases) onPhrase(p);
      return { verdicts };
    },
    forget: () => {},
    written: () => ({ stdout: "", stderr: "" }),
  }) as Toplevel;

describe("positions", () => {
  it("turns UTF-8 byte columns into UTF-16 units, line by line", () => {
    const lines = ['let s = "é𝄞"', "let x"];
    // "let s = " is 8 bytes; é is 2 bytes and 1 unit; 𝄞 is 4 bytes and 2 units.
    expect(lspPosition(lines, 1, 8 + 1)).toEqual({ line: 0, character: 9 });
    expect(lspPosition(lines, 1, 8 + 2 + 4)).toEqual({ line: 0, character: 8 + 1 + 2 });
    expect(lspPosition(lines, 2, 3)).toEqual({ line: 1, character: 3 });
  });

  it("clamps a position past the text", () => {
    expect(lspPosition(["ab"], 9, 9)).toEqual({ line: 0, character: 2 });
  });
});

describe("running", () => {
  it("streams each phrase's output, then its answer, and ends ok", () => {
    const streamed: string[][] = [];
    const run = execute(
      fake(
        [
          phrase({ stdout: "hi\n", printed: "val x : int = 1\n" }),
          phrase({ stderr: "oops\n", line: 2, endLine: 2 }),
        ],
        null,
      ),
      { text: "let x = 1\nlet () = ()", firstLine: 0 },
      { onItems: (items) => streamed.push(items.map((i) => i.kind)) },
    );
    expect(run.status).toBe("ok");
    expect(streamed).toEqual([
      ["text/x-ansi", "application/vnd.playground.code+json"],
      ["text/x-ansi"],
    ]);
    expect(run.items[1]).toMatchObject({ data: { language: "ocaml", text: "val x : int = 1" } });
  });

  it("makes an error of an exception and of a compile error, at the phrase", () => {
    const run = execute(
      fake(
        [
          phrase({
            ok: false,
            printed: 'Exception: Failure "boom".\n',
            line: 1,
            endLine: 1,
            endColumn: 9,
          }),
          phrase({
            ok: false,
            line: 2,
            endLine: 2,
            endColumn: 5,
            diagnostics: [
              {
                kind: "error",
                message: "Error: nope",
                line: 2,
                column: 1,
                endLine: 2,
                endColumn: 3,
              },
            ],
          }),
        ],
        null,
      ),
      { text: 'let () = failwith "boom"\nlet y', firstLine: 0 },
    );
    expect(run.status).toBe("error");
    expect(run.diagnostics).toEqual([
      {
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 9 } },
        severity: 1,
        source: "ocaml",
        message: 'Exception: Failure "boom".',
      },
      {
        range: { start: { line: 1, character: 1 }, end: { line: 1, character: 3 } },
        severity: 1,
        source: "ocaml",
        message: "nope",
      },
    ]);
  });

  it("keeps a warning as a warning, and the run ok", () => {
    const message = "Warning 11 [redundant-case]: this match case is unused.";
    const run = execute(fake([phrase({ diagnostics: [{ kind: "warning", message }] })], null), D);
    expect(run.status).toBe("ok");
    expect(run.diagnostics[0]).toMatchObject({
      severity: 2,
      message: "Warning 11: this match case is unused.",
    });
  });

  it("words an error as the editor does, without the compiler's word for it and the columns below", () => {
    expect(worded("Error: Not\n       included in\n         S\n\n       Why")).toBe(
      "Not\nincluded in\n  S\n\nWhy",
    );
    expect(worded("Error: Not\n       found\n  Hint: a\n    b")).toBe("Not\nfound\nHint: a\n  b");
    expect(worded("Error: Not\nHint: a\n b")).toBe("Not\nHint: a\n b");
  });

  it("gives the toplevel the document, and for a check the tests", () => {
    const seen: (string | null)[] = [];
    const toplevel: Toplevel = {
      forget: () => {},
      written: () => ({ stdout: "", stderr: "" }),
      run: (code, tests) => {
        seen.push(code, tests);
        return { verdicts: [{ name: "a", passed: true, detail: "" }] };
      },
    };
    expect(execute(toplevel, D, { tests: "T" }).verdicts).toHaveLength(1);
    execute(toplevel, D);
    expect(seen).toEqual(["D", "T", "D", null]);
  });

  it("asks the toplevel to run structures, or phrases", () => {
    const seen: boolean[] = [];
    const toplevel: Toplevel = {
      forget: () => {},
      written: () => ({ stdout: "", stderr: "" }),
      run: (_code, _tests, _on, options) => {
        seen.push(options.structure);
        return { verdicts: null };
      },
    };
    execute(toplevel, D);
    execute(toplevel, D, { language: "oxcaml", structure: true });
    expect(seen).toEqual([false, true]);
  });

  it("puts the toplevel's lines, counted from the reader's code, back on the document's", () => {
    // Two hidden lines, then the reader's code: its line 1 is the document's line 3.
    const run = execute(
      fake(
        [
          phrase({
            ok: false,
            line: 2,
            endLine: 2,
            endColumn: 5,
            printed: "Exception: Not_found.\n",
          }),
          phrase({
            ok: false,
            line: 1,
            endLine: 1,
            endColumn: 4,
            diagnostics: [
              {
                kind: "error",
                message: "Error: nope",
                line: 1,
                column: 1,
                endLine: 1,
                endColumn: 3,
              },
            ],
          }),
        ],
        null,
      ),
      { text: "let x = 1\nopen List\nlet a = 1\nlet b = raise Not_found", firstLine: 2 },
    );
    expect(run.diagnostics.map((d) => d.range.start.line)).toEqual([3, 2]);
  });

  it("names each step as a reader would, from the reader's code", () => {
    const names: string[] = [];
    const toplevel: Toplevel = {
      forget: () => {},
      written: () => ({ stdout: "", stderr: "" }),
      run: (_code, _tests, _on, options) => {
        const at = { column: 0, endLine: 1, endColumn: 0 };
        for (const start of [
          { part: "code" as const, line: -1, ...at },
          { part: "code" as const, line: 3, ...at },
          { part: "tests" as const, line: 2, ...at },
          { part: "check" as const, name: "adds" },
        ])
          options.onStart(start);
        return { verdicts: null };
      },
    };
    execute(toplevel, D, { onStep: (n) => names.push(n) });
    expect(names).toEqual([
      "a phrase of the prelude or setup",
      "the phrase at line 3",
      "the phrase at line 2 of the tests",
      'the check "adds"',
    ]);
  });
});
