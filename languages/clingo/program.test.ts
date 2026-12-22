import { expect, test } from "vitest";
import { compareTerms, readAtom } from "./atoms.ts";
import { countLines, readMessages } from "./messages.ts";
import { readProgram, tokenize } from "./program.ts";

const mentions = (text: string) =>
  readProgram(text).map((s) => s.mentions.map((m) => `${m.defines ? "+" : ""}${m.signature}`));

test("a program's statements, with the predicates each defines and uses", () => {
  expect(mentions("edge(1,2). edge(X,Y) :- edge(Y,X), not cut(X), X != n.")).toEqual([
    ["+edge/2"],
    ["+edge/2", "edge/2", "cut/1"],
  ]);
  expect(mentions("{ in(X) : node(X) } = k. 1 { a ; -b } 1 :- c.")).toEqual([
    ["+in/1", "node/1"],
    ["+a/0", "+-b/0", "c/0"],
  ]);
  expect(mentions("p(S) :- S = #sum { W,big : w(W), ok }, q((a,b)), @f(a) = 1.")).toEqual([
    ["+p/1", "w/1", "ok/0", "q/1"],
  ]);
  expect(mentions(":~ in(X). [w@1,x] #minimize { c@2,X : in(X) }.")).toEqual([["in/1"], ["in/1"]]);
  expect(mentions("#show p/2. #show f(X) : q(X). #const n = 3. #external e(X) : q(X).")).toEqual([
    ["p/2"],
    ["q/1"],
    [],
    ["+e/1", "q/1"],
  ]);
  expect(mentions("p(1,2;3,4). p. p(")).toEqual([["+p/2"], ["+p/0"], ["+p/0"]]);
});

test("comments belong to the statement below them; a script is one token", () => {
  const [first, second] = readProgram(
    "% not this one\n\n% The nodes.\n%* and\nmore *%\nnode(1..3). % after\nedge(1,2).",
  );
  expect(first?.comment).toBe("The nodes.\nand\nmore");
  expect(second?.comment).toBe("");
  expect(tokenize('#script (lua)\nx = "." -- %\n#end. a.').map((t) => t.kind)).toEqual([
    "script",
    "name",
    "symbol",
  ]);
  expect(tokenize("%* a %* b *% c *% p.").map((t) => t.kind)).toEqual([
    "comment",
    "name",
    "symbol",
  ]);
});

test("clingo's messages have their places, whose columns count bytes", () => {
  const source = 'p("é", X) :- q.\nr :- s(.\n';
  const text = [
    "program.lp:1:1-17: error: unsafe variables in:",
    '  p("é",X):-[#inc_base];q.',
    "program.lp:1:9-10: note: 'X' is unsafe",
    "",
    "program.lp:2:8-9: error: syntax error, unexpected .",
    "",
  ].join("\n");
  const at = (line: number, from: number, to: number) => ({
    start: { line, character: from },
    end: { line, character: to },
  });
  expect(readMessages(text, source)).toEqual([
    {
      severity: "error",
      text: "unsafe variables in:\n  p(\"é\",X):-[#inc_base];q.\n'X' is unsafe",
      range: at(0, 7, 8),
    },
    { severity: "error", text: "syntax error, unexpected .", range: at(1, 7, 8) },
  ]);
});

test("line numbers count from the reader's first line; a hidden one says so", () => {
  expect(countLines("program.lp:5:1-3: info: x\nprogram.lp:4:1-5:2: error: y", 3)).toBe(
    "program.lp:2:1-3: info: x\nprogram.lp:1:1-2:2: error: y",
  );
  expect(countLines("program.lp:2:1-4: info: x", 3)).toBe("program.lp:hidden line 2:1-4: info: x");
});

test("atoms are taken apart at the commas between their arguments", () => {
  expect(readAtom('p(1,"a,)",f(2,3),(4,5))')).toEqual({
    signature: "p/4",
    args: ["1", '"a,)"', "f(2,3)", "(4,5)"],
  });
  expect(readAtom("-q")).toEqual({ signature: "-q/0", args: [] });
  expect(readAtom("(1,2)")).toEqual({ signature: "", args: ["(1,2)"] });
  expect(["b", "10", "9", "a"].sort(compareTerms)).toEqual(["9", "10", "a", "b"]);
});
