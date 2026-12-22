import { expect, test } from "vitest";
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
  expect(mentions("-p(X) :- q(X). #show -p/1.")).toEqual([["+-p/1", "q/1"], ["-p/1"]]);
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
