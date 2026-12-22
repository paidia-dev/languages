import { MAX_CHECKING_RANGES } from "@paidia/protocol";
import { describe, expect, it } from "vitest";
import { joinRanges, stillChecking } from "./progress.ts";
import { compose, definesMain, leanString, renderRun, runner } from "./run.ts";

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

  it("hides the output of hidden text before the document, and places what follows it at its end", () => {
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
  it("is found at the top level and in a section, not in a namespace", () => {
    expect(definesMain([{ name: "main", kind: 12 }])).toBe(true);
    expect(definesMain([{ name: "A", kind: 2, children: [{ name: "main" }] }])).toBe(true);
    expect(definesMain([{ name: "N", kind: 3, children: [{ name: "main" }] }])).toBe(false);
    expect(definesMain(null)).toBe(false);
  });

  it("is run with the input and arguments as Lean string literals", () => {
    expect(leanString('a "b"\n\\é')).toBe('"a \\"b\\"\\n\\\\é"');
    expect(leanString("\b\f\\b")).toBe('"\\x08\\x0c\\\\b"');
    const text = runner("line\n", ["x", "y z"]);
    expect(text).toContain('{ data := "line\\n".toUTF8 }');
    expect(text).toContain('Main.run _root_.main ["x", "y z"]');
    expect(text.startsWith("\n")).toBe(true);
  });

  it("follows the document and its tests; hidden text before it shifts its lines", () => {
    expect(compose("doc", [{ text: "test", role: "tests" }], "run")).toEqual({
      text: "doc\ntest\nrun",
      offset: 0,
    });
    expect(compose("doc", [{ text: "a\nb", role: "prelude" }], "")).toEqual({
      text: "a\nb\ndoc",
      offset: 2,
    });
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
