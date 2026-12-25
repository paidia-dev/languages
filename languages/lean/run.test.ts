import { MAX_CHECKING_RANGES } from "@paidia/protocol";
import { describe, expect, it } from "vitest";
import { joinRanges, stillChecking } from "./progress.ts";
import {
  afterMessages,
  isMain,
  mains,
  renderRun,
  untilExit,
  withMark,
  withoutTrace,
} from "./run.ts";

const at = (line: number, character = 0) => ({
  start: { line, character },
  end: { line, character: character + 1 },
});

describe("renderRun", () => {
  it("gives the output in the document's order, then the problems", () => {
    const rendered = renderRun([
      { range: at(3), severity: 1, message: "type mismatch" },
      { range: at(2), severity: 3, message: "42" },
      { range: at(1), severity: 3, message: "hello\n" },
      { range: at(4), severity: 3, message: "silent", isSilent: true },
      { range: at(5), severity: 4, message: "a hint" },
    ]);
    expect(rendered.status).toBe("error");
    expect(rendered.items).toEqual([
      { kind: "text/plain", data: "hello\n" },
      { kind: "text/plain", data: "42\n" },
      {
        kind: "application/vnd.playground.diagnostics+json",
        data: [{ range: at(3), severity: 1, message: "type mismatch", source: "lean" }],
      },
    ]);
  });

  it("hides the output of the page's lines, and places what follows the document at its end", () => {
    const rendered = renderRun(
      [
        { range: at(0), severity: 3, message: "setup" },
        { range: at(2), severity: 3, message: "mine" },
        { range: at(9), severity: 1, message: "main failed" },
      ],
      2,
      3,
    );
    expect(rendered.items[0]).toEqual({ kind: "text/plain", data: "mine\n" });
    const [problem] = (rendered.items[1] ?? { data: [] }).data as { range: unknown }[];
    expect(problem?.range).toEqual({
      start: { line: 2, character: 0 },
      end: { line: 2, character: 0 },
    });
  });

  it("cuts an output too long for a page, and says so", () => {
    const { items } = renderRun([
      { range: at(1), severity: 3, message: "a".repeat(5_000_000) },
      { range: at(2), severity: 3, message: "42" },
    ]);
    expect(items[0]?.data).toMatch(/^a{500000,}\[\d+ more characters not shown\]\n$/);
    expect(items[1]?.data).toBe("42\n");
  });
});

describe("main", () => {
  it("may be defined after `def`, and is what Lean calls so", () => {
    const text =
      "open Nat in\npartial def main := main'\n  def _root_.main\ndef N.main\ndef main'\n";
    expect(mains(text)).toEqual([
      { line: 1, character: 12 },
      { line: 2, character: 13 },
      { line: 4, character: 4 },
    ]);
    const hover = (value: string) => ({ contents: { kind: "markdown", value } });
    expect(isMain(hover("```lean\nmain (args : List String) : IO Unit\n```"))).toBe(true);
    expect(isMain(hover("```lean\nN.main : IO Unit\n```"))).toBe(false);
    expect(isMain(hover("```lean\nmain' : IO Unit\n```"))).toBe(false);
    expect(isMain(hover('```lean\n"def main" : String\n```'))).toBe(false);
    expect(isMain(null)).toBe(false);
  });

  it("runs the text that Lean reads: up to an #exit", () => {
    const text = "def main := 1\n#exit\nfoo\n";
    const exit = { range: at(1), severity: 2, message: "using 'exit' to interrupt Lean" };
    expect(untilExit(text, [exit])).toBe("def main := 1\n");
    expect(untilExit(text, [])).toBe(text);
  });

  it("prints what comes after the mark, however it is cut, and all if there is none", () => {
    const mark = `${/"(.*)"/.exec(withMark(""))?.[1]}\n`;
    for (const chunks of [
      [`2\n${mark}done\n`],
      ["2\n", mark.slice(0, 5), `${mark.slice(5)}do`, "ne\n"],
      ["done\n"],
    ]) {
      let said = "";
      const output = afterMessages((text) => {
        said += text;
      });
      for (const chunk of chunks) output.read(chunk);
      output.end();
      expect(said).toBe("done\n");
    }
  });

  it("is stopped at a stack overflow, and Lean's account of it is not shown", () => {
    for (const [chunks, overflowed] of [
      [["mine\n", "deep recursion was detected at 'interpreter' (…", "#1 f\n"], true],
      [
        [
          "mine\n",
          "terminate called after throwing",
          "\n  what():  deep recursion was detected at",
        ],
        true,
      ],
      [["mine\n\nStack overflow detected. Aborting.\n"], true],
      [["mine\n"], false],
    ] as const) {
      let said = "";
      let stops = 0;
      const errors = withoutTrace(
        (text) => {
          said += text;
        },
        () => stops++,
      );
      for (const chunk of chunks) errors.read(chunk);
      expect(said.trim()).toBe("mine");
      expect([errors.overflowed(), stops]).toEqual([overflowed, Number(overflowed)]);
    }
  });
});

describe("progress", () => {
  it("is what Lean still checks: not a fatal error's range", () => {
    expect(
      stillChecking([{ range: at(0), kind: 1 }, { range: at(1), kind: 2 }, { range: at(2) }]),
    ).toEqual([at(0), at(2)]);
  });

  it("joins ranges that touch, and what is past the most into the last", () => {
    const touching = [
      { start: { line: 0, character: 0 }, end: { line: 1, character: 0 } },
      { start: { line: 1, character: 0 }, end: { line: 2, character: 0 } },
    ];
    expect(joinRanges(touching)).toEqual([
      { start: { line: 0, character: 0 }, end: { line: 2, character: 0 } },
    ]);
    const apart = Array.from({ length: MAX_CHECKING_RANGES + 3 }, (_, i) => at(i * 2));
    const joined = joinRanges(apart);
    expect(joined).toHaveLength(MAX_CHECKING_RANGES);
    expect(joined.at(-1)?.end).toEqual(apart.at(-1)?.end);
  });
});
