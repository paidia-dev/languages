import { expect, test } from "vitest";
import { drawings, image } from "./diagram.ts";
import type { Answer, Hole } from "./engine.ts";
import {
  diagnostics,
  goalOf,
  message,
  place,
  progress,
  summary,
  syntaxMessage,
} from "./messages.ts";
import { commands, completions } from "./words.ts";

test("a place counts code points and marks the word there", () => {
  const lines = ["#define 𝓕 : A₀ := (f x)", "  x"];
  const at = (line: number, column: number | null) => {
    const { start, end } = place(lines, line, column);
    return [start.line, start.character, end.character];
  };
  expect(at(1, 9)).toEqual([0, 8, 10]);
  expect(at(1, 13)).toEqual([0, 13, 15]);
  expect(at(1, 19)).toEqual([0, 19, 20]);
  expect(at(2, null)).toEqual([1, 2, 3]);
  // Past the end, as an error at the end of the text is.
  expect(at(3, 1)).toEqual([1, 0, 1]);
  // A tab reaches to the next multiple of 8.
  const { start, end } = place(["#def b\t:\tUnit := foo"], 1, 25);
  expect([start.character, end.character]).toEqual([17, 20]);
});

test("a message leaves out its own place and counts the others from the reader's code", () => {
  const text =
    "undefined variable: x\nmain.rzk (line 5, column 2):\nseen at\n  main.rzk:5:2\n  main.rzk:2:9";
  expect(message(text, 3)).toBe(
    "undefined variable: x\nseen at\n  line 2, column 2\n  in the hidden lines before the code",
  );
  expect(message("Hole ?a at main.rzk:3:4\n  Goal: U\n")).toBe("Hole ?a\n  Goal: U");
  expect(syntaxMessage("syntax error at line 2, column 5 before `x'\nmore")).toBe(
    "syntax error before `x'",
  );
  // A term printed at each level, cut within a character of two UTF-16 units.
  const long = message(`${"x".repeat(9_999)}𝓕${"y".repeat(1_000_000)}`);
  expect(long).toBe(`${"x".repeat(9_999)} … cut`);
});

test("an error at the end of the text, and Rzk stopped", () => {
  const [end] = diagnostics("a\n b", {
    parse: { file: "main.rzk", message: "syntax error at end of file" },
  });
  expect(end).toMatchObject({
    message: "syntax error",
    range: { start: { line: 1, character: 1 }, end: { line: 1, character: 2 } },
  });
  expect(diagnostics("hidden\ncode", { stopped: "why" }, 1)).toEqual([
    {
      range: { start: { line: 1, character: 0 }, end: { line: 1, character: 4 } },
      severity: 1,
      source: "rzk",
      message: "Rzk stopped: why.",
    },
  ]);
});

test("a hole's goal: the shape, the topes, and what a modality keeps out", () => {
  const plain = { modality: "_id", locks: "_id", accessible: true };
  const hole: Hole = {
    name: null,
    goal: "Δ¹",
    shape: { binder: "t", tope: "t ≤ s" },
    cubeVars: [{ ...plain, name: "s", type: "2" }],
    topeInfo: [
      { ...plain, tope: "⊤" },
      { ...plain, tope: "s ≡ 0₂" },
    ],
    termVars: [{ name: "x", type: "A", modality: "♭", locks: "♯", accessible: false }],
  };
  expect(goalOf(hole)).toEqual({
    data: {
      goals: [
        {
          name: "?",
          hypotheses: [
            { names: ["s"], type: { text: "2" } },
            { names: ["tope"], type: { text: "s ≡ 0₂" } },
            { names: ["× x"], type: { text: "A  [modality: ♭, locks: ♯]" } },
          ],
          conclusion: { text: "(t : Δ¹ | t ≤ s)" },
        },
      ],
    },
  });
  const many = Array.from({ length: 1001 }, () => ({ ...plain, name: "x", type: "A" }));
  expect(goalOf({ ...hole, topeInfo: [], cubeVars: [], termVars: many }).left).toMatch(
    /^\d+ more names? in scope\n$/,
  );
});

test("progress: steps apart from what a program computes", () => {
  const steps: string[] = [];
  const printed: string[] = [];
  const line = progress({ step: (s) => steps.push(s), print: (t) => printed.push(t) });
  for (const said of [
    "Checking module from main.rzk",
    "[ 1 out of 2 ] Checking #define f",
    "[ 2 out of 2 ] Computing NF for f",
    "[ 2 out of 2 ]  \\ x → x",
    "traced",
  ])
    line(said);
  expect(steps).toEqual(["Checking #define f", "Computing NF for f"]);
  expect(printed).toEqual(["Computing NF for f\n", "  \\ x → x\n", "traced\n"]);
});

test("nothing of the hidden commands but their errors", () => {
  const hidden =
    '#lang rzk-1\n{- #def -} #def a--b : U := ? -- #def\n#set-option "#def" = ""\n#compute a--b';
  expect(commands(hidden)).toBe(3);
  const printed: string[] = [];
  const line = progress({ step: () => {}, print: (t) => printed.push(t) }, commands(hidden));
  for (const said of [
    "[ 3 out of 4 ] Computing WHNF for a--b",
    "[ 3 out of 4 ]  U",
    "[ 4 out of 4 ] Computing WHNF for U",
    "[ 4 out of 4 ]  U",
  ])
    line(said);
  expect(printed).toEqual(["Computing WHNF for U\n", "  U\n"]);
  const found = (severity: "error" | "warning", at: number) => ({
    severity,
    code: "",
    message: `${severity} ${at}`,
    hole: null,
    location: { line: at, column: 1 },
  });
  const answer = { diagnostics: [found("error", 1), found("warning", 1), found("warning", 2)] };
  expect(diagnostics("a\nb", answer as Answer, 1).map((d) => d.message)).toEqual([
    "error 1",
    "warning 2",
  ]);
});

test("the summary counts what is left open or taken for granted, hidden or not", () => {
  const said = (document: string, holes: number[], firstLine = 0) => {
    const found = holes.map((line) => ({ severity: "warning", hole: {}, location: { line } }));
    return summary(document, { diagnostics: found } as unknown as Answer, firstLine).trim();
  };
  expect(said("#def a : U := U", [])).toBe("Everything is ok!");
  expect(said("\n", [2], 1)).toBe("Checked, with 1 hole left to fill.");
  expect(said("\n", [1], 1)).toBe("Checked, with 1 hole left in the hidden lines.");
  expect(said("\n", [1, 1, 2], 1)).toBe(
    "Checked, with 3 holes left to fill, 2 of them in the hidden lines.",
  );
  expect(said("#postulate a : U -- #postulate", [1])).toBe(
    "Checked, with 1 hole left to fill. 1 postulate is taken without a proof.",
  );
  expect(said("#postulate a : U\n#postulate b : U\n", [], 2)).toBe(
    "Everything is ok! 2 postulates in the hidden lines are taken without a proof.",
  );
  // An assumption is an argument of what uses it.
  expect(said("#postulate a : U\n#assume A : U\n#postulate b : U\n", [], 1)).toBe(
    "Everything is ok! 2 postulates are taken without a proof, 1 of them in the hidden lines.",
  );
});

test("of a Markdown document only the blocks of Rzk are read", () => {
  const text =
    "# `#def`\n```rzk\n#def a : U := U\n```\n```text\n#def\n```\n``` {.rzk #x}\n#def b : U := a\n";
  expect(commands(text)).toBe(2);
  expect(commands(text, 8)).toBe(1);
  expect(commands(text.replace("```rzk\n", ""))).toBe(4);
});

test("a diagram stands alone, in the page's colours", () => {
  const drawn = image(
    "a<b",
    '<svg class="rzk-render" viewBox="0 0 1 1">\n<path d="M0 0" stroke="red" stroke-width="3" marker-end="url(#arrow)"><title>f x</title></path>\n<text x="0" y="0" fill="red">f <a></text>\n<text x="1"></text>\n</svg>',
  );
  expect(drawn).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" /);
  expect(drawn).toContain('viewBox="-175 -30 350 60" width="224" height="38"');
  expect(drawn).toContain('<marker id="red"');
  expect(drawn).toContain('stroke="var(--pg-ansi-1, #c62828)"');
  expect(drawn).toContain(">f &lt;a&gt;</text>");
  expect(drawn.match(/<title>.*?<\/title>/g)).toEqual([
    "<title>a&lt;b: points f &lt;a&gt;</title>",
  ]);

  const found: string[] = [];
  const line = drawings({ step: () => {}, draw: (name) => found.push(name) });
  for (const said of ["[ 1 out of 1 ] Checking #define f", '<svg class="rzk-render">', "</svg>"])
    line(said);
  expect(found).toEqual(["f"]);
});

test("completion: definitions, then the names bound in the text, then Rzk's words", () => {
  const offered = completions(
    [{ label: "id" }],
    "#lang rzk-1\n-- a note\n#define id (A : U) : A → A := \\ x₁ → x₁ {- old -}\n",
  ).map((item) => item["label"]);
  expect(offered.slice(0, 4)).toEqual(["id", "A", "x₁", "#lang rzk-1"]);
  expect(offered).not.toContain("note");
  expect(offered.filter((label) => label === "U")).toEqual(["U"]);
});
