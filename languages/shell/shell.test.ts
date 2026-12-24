import { applyItems } from "@paidia/core/items";
import type { Item } from "@paidia/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fileTree } from "./files.ts";
import { findings } from "./findings.ts";
import { located, scriptLines } from "./messages.ts";
import { definitions, isCommand, wordAt } from "./scan.ts";
import { AT_ONCE, LONGEST, type Stream, writer } from "./writer.ts";

describe("the shell's messages", () => {
  const errors = "main.sh: line 4: foo: command not found\nls: cannot access 'x'\n";
  it("name the script's own lines, without the page's", () => {
    expect(scriptLines(errors, 2)).toContain("main.sh: line 2: foo:");
    expect(scriptLines("main.sh: line 1: x\n", 2)).toBe("the setup: line 1: x\n");
  });
  it("become diagnostics at their line, each once", () => {
    const text = "echo\n  foo  \n";
    expect(located(text, scriptLines(errors + errors, 2), 1)).toEqual([
      {
        range: { start: { line: 1, character: 2 }, end: { line: 1, character: 5 } },
        severity: 1,
        source: "shell",
        message: "foo: command not found",
      },
    ]);
  });
  it("mark a syntax error once, at the last word when the text ended too early", () => {
    const quoted = "main.sh: line 1: syntax error near `)'\nmain.sh: line 1: `echo )'\n";
    expect(located("echo )\n", quoted, 1)).toHaveLength(1);
    const early = "main.sh: line 3: syntax error: unexpected end of file\n";
    expect(located("if true; then\n  echo a\n", early, 1).map((d) => d.range)).toEqual([
      { start: { line: 1, character: 7 }, end: { line: 1, character: 8 } },
    ]);
  });
});

it("ShellCheck's columns are code points from 1, the protocol's UTF-16 from 0", () => {
  const place = { line: 1, endLine: 1, column: 8, endColumn: 10 };
  const json = JSON.stringify({
    comments: [
      {
        ...place,
        level: "info",
        code: 2086,
        message: "Double quote",
        fix: { replacements: [{ ...place, endColumn: 8, replacement: '"' }] },
      },
    ],
  });
  const at = (character: number) => ({ line: 0, character });
  expect(findings("echo 🐚 $x\n", json)).toEqual([
    {
      range: { start: at(8), end: at(10) },
      severity: 3,
      source: "shellcheck",
      code: "SC2086",
      message: "Double quote",
      fix: [{ range: { start: at(8), end: at(8) }, newText: '"' }],
    },
  ]);
});

it("a syntax error, which ShellCheck places at a point, marks the word there or before", () => {
  const error = (line: number, column: number) => ({
    ...{ line, column, endLine: line, endColumn: column },
    ...{ level: "error", code: 1072, message: "Expected a command", fix: null },
  });
  const json = JSON.stringify({ comments: [error(1, 10), error(1, 14), error(3, 1)] });
  const marks = findings("if true; then \n\n", json).map((f) => f.range);
  const then = { start: { line: 0, character: 9 }, end: { line: 0, character: 13 } };
  expect(marks).toEqual([then, then, then]);
});

it("the files left are one tree, with the start of each text", () => {
  expect(
    fileTree("Files", [
      { path: "a" },
      { path: "a/b.txt", size: 9, text: "one\n  two\n" },
      { path: "l", target: "a" },
    ]),
  ).toEqual({
    label: "Files",
    kind: "directory",
    children: [
      {
        label: "a/",
        kind: "directory",
        children: [
          {
            label: "b.txt (9 bytes)",
            kind: "file",
            children: [
              { label: "one", kind: "line" },
              { label: "\u00a0\u00a0two", kind: "line" },
            ],
          },
        ],
      },
      { label: "l → a", kind: "file", children: [] },
    ],
  });
  expect(fileTree("Files", [])).toBeUndefined();
  const cut = fileTree("Files", [{ path: "a" }, { path: "", more: true }]);
  expect(cut?.children?.at(-1)).toEqual({ label: "…", kind: "more" });
});

describe("the scan", () => {
  it("finds a parameter, a command and an argument", () => {
    const line = 'if [ "$#" -gt 1 ]; then sort "$files" -r; fi';
    expect(wordAt(line, 8)).toMatchObject({ text: "#", parameter: true });
    expect(wordAt(line, 32)).toMatchObject({ text: "files", parameter: true });
    const sort = wordAt(line, 25);
    expect(sort).toMatchObject({ text: "sort", parameter: false });
    expect(isCommand(line, sort?.start ?? 0)).toBe(true);
    expect(isCommand("echo sort", 5)).toBe(false);
  });
  it("finds a command after a case pattern and after assignments", () => {
    const starts = (line: string) => isCommand(`${line}sort`, line.length);
    for (const line of [
      "  a | b) ",
      "case $x in a) ",
      "a) ls;; b) ",
      'IFS=, LC_ALL="C" ',
      "$(X=1 ",
    ])
      expect([line, starts(line)]).toEqual([line, true]);
    for (const line of ["echo $(ls) ", "echo x=1 ", "x=1; echo "])
      expect([line, starts(line)]).toEqual([line, false]);
  });
  it("finds what the script defines", () => {
    const text =
      "greet() { local who=$1; }\nfunction bye {\nfor f in *; do\nread -r a b <<< x # c=1\n";
    expect(definitions(text).map((d) => `${d.kind} ${d.name} ${d.line}`)).toEqual([
      "function greet 0",
      "variable who 0",
      "function bye 1",
      "variable f 2",
      "variable a 3",
      "variable b 3",
    ]);
  });
});

describe("what a script writes", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A writer, what the page shows of it, and how often it sent. */
  const page = () => {
    const seen = { items: [] as Item[], sent: 0 };
    const out = writer((more) => {
      seen.sent += 1;
      seen.items = applyItems(seen.items, more);
    });
    return { out, seen, texts: () => seen.items.map((i) => (i.data as { text: string }).text) };
  };
  /** The items shown for a few `writes`. */
  const shown = (...writes: [Stream, string][]) => {
    const { out, texts } = page();
    for (const [stream, text] of writes) out.write(stream, text);
    return texts();
  };

  it("goes at once while it is little, then every 40 ms", () => {
    vi.useFakeTimers();
    const { out, seen, texts } = page();
    const all = (n: number) => ["x".repeat(n)];
    for (let i = 0; i < AT_ONCE; i++) out.write("stdout", "x");
    expect([seen.sent, texts()]).toEqual([AT_ONCE, all(AT_ONCE)]);
    for (let i = 0; i < 1000; i++) out.write("stdout", "x");
    expect([seen.sent, texts()]).toEqual([AT_ONCE, all(AT_ONCE)]);
    vi.advanceTimersByTime(40);
    expect([seen.sent, texts()]).toEqual([AT_ONCE + 1, all(AT_ONCE + 1000)]);
    // A pause earns the writes that go at once back.
    vi.advanceTimersByTime(10_000);
    out.write("stdout", "x");
    out.write("stdout", "x");
    expect([seen.sent, texts()]).toEqual([AT_ONCE + 3, all(AT_ONCE + 1002)]);
  });

  it("is one item for as long as it is one stream", () => {
    expect(shown(["stdout", "a"], ["stdout", "b\n"], ["stderr", "c\n"], ["stdout", "d"])).toEqual([
      "ab\n",
      "c\n",
      "d",
    ]);
  });

  it("is cut between lines when long", () => {
    const long = "x\n".repeat(LONGEST);
    expect(shown(["stdout", "a"], ["stdout", `b\n${long}c`], ["stdout", "d"])).toEqual([
      "ab\n",
      long,
      "cd",
    ]);
    const line = "x".repeat(3 * LONGEST);
    expect(shown(["stdout", "a"], ["stdout", line], ["stdout", "b"]).join("")).toBe(`a${line}b`);
  });
});
