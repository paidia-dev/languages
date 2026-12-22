import { expect, test } from "vitest";
import { asked, type Pass } from "./passes.ts";

const KNOWN: Record<string, Pass> = {
  mem2reg: { pipeline: "mem2reg", on: "function" },
  licm: { pipeline: "loop-mssa(licm)", on: "function" },
  inline: { pipeline: "inline", on: "cgscc" },
};

test("the pipelines of a text and the reader's choice", () => {
  const run = "; RUN: opt -passes=gvn %s";
  const pipelines = (...args: Parameters<typeof asked>) => asked(...args).pipelines;
  expect(pipelines("", [], KNOWN)).toEqual(["mem2reg"]);
  expect(pipelines(run, ["run-line", "none", "none"], KNOWN)).toEqual(["gvn"]);
  expect(pipelines(run, ["run-line", "licm"], KNOWN)).toEqual(["gvn", "loop-mssa(licm)"]);
  expect(pipelines(run, ["mem2reg", "licm", "none"], KNOWN)).toEqual(["mem2reg,loop-mssa(licm)"]);
  expect(pipelines("", ["mem2reg", "inline", "licm"], KNOWN)).toEqual([
    "function(mem2reg),cgscc(inline),function(loop-mssa(licm))",
  ]);
});

test("what is left out of a RUN line is said", () => {
  expect(asked("; RUN: opt -passes=gvn -S -mtriple=x86_64 %s", [], KNOWN)).toEqual({
    pipelines: ["gvn"],
    notes: ["left out of the RUN line, whose result may be another: -mtriple=x86_64"],
  });
  expect(asked("; RUN: opt -gvn -S %s", [], KNOWN)).toEqual({
    pipelines: ["mem2reg"],
    notes: [
      "the RUN line has no option `-passes` with a pass: this is mem2reg",
      "left out of the RUN line, whose result may be another: -gvn",
    ],
  });
  expect(asked("; RUN: opt -gvn -S %s", ["licm"], KNOWN).notes).toEqual([]);
});
