import { describe, expect, it } from "vitest";
import type { ForkDiagnostic } from "./compiler.ts";
import { documentDiagnostics, MAIN, sources, toLsp } from "./sources.ts";

const diagnostic = (d: Partial<ForkDiagnostic>): ForkDiagnostic => ({
  severity: "error",
  message: "Found: String, Required: Int",
  rendered: "",
  file: MAIN,
  line: 1,
  column: 15,
  endLine: 1,
  endColumn: 20,
  code: null,
  ...d,
});

describe("sources", () => {
  it("puts the hidden files before the document, each a file of its own", () => {
    expect(sources("@main def m() = ()", [], [{ text: "val a = 1" }])).toEqual([
      { path: "Context1.scala", content: "val a = 1" },
      { path: MAIN, content: "@main def m() = ()" },
    ]);
  });
});

describe("toLsp", () => {
  it("keeps the fork's positions, which count from 0 as LSP's do", () => {
    expect(toLsp(diagnostic({ code: "E007" }))).toEqual({
      range: { start: { line: 1, character: 15 }, end: { line: 1, character: 20 } },
      severity: 1,
      source: "scala",
      message: "Found: String, Required: Int",
      code: "E007",
    });
  });

  it("makes a warning severity 2, and an unknown place the start", () => {
    const d = toLsp(
      diagnostic({ severity: "warning", line: null, column: null, endLine: null, endColumn: null }),
    );
    expect(d.severity).toBe(2);
    expect(d.range).toEqual({ start: { line: 0, character: 0 }, end: { line: 0, character: 0 } });
  });
});

describe("documentDiagnostics", () => {
  it("places a hidden file's diagnostic at the start, naming its file and line", () => {
    const [d] = documentDiagnostics([diagnostic({ file: "Context1.scala", line: 2 })]);
    expect(d?.range.start).toEqual({ line: 0, character: 0 });
    expect(d?.message).toBe("Context1.scala:3: Found: String, Required: Int");
  });

  it("keeps the document's own where they are", () => {
    const [d] = documentDiagnostics([diagnostic({})]);
    expect(d?.range.start).toEqual({ line: 1, character: 15 });
  });
});
