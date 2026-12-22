import { expect, test } from "vitest";
import { pipelines, type Pass } from "./passes.ts";

const KNOWN: Record<string, Pass> = {
  mem2reg: { pipeline: "mem2reg", on: "function" },
  licm: { pipeline: "loop-mssa(licm)", on: "function" },
  inline: { pipeline: "inline", on: "cgscc" },
};

test("the pipelines of a text and the reader's choice", () => {
  const run = "; RUN: opt -passes=gvn %s";
  expect(pipelines("", [], KNOWN)).toEqual(["mem2reg"]);
  expect(pipelines(run, ["run-line", "none", "none"], KNOWN)).toEqual(["gvn"]);
  expect(pipelines(run, ["run-line", "licm"], KNOWN)).toEqual(["gvn", "loop-mssa(licm)"]);
  expect(pipelines(run, ["mem2reg", "licm", "none"], KNOWN)).toEqual(["mem2reg,loop-mssa(licm)"]);
  expect(pipelines("", ["mem2reg", "inline", "licm"], KNOWN)).toEqual([
    "function(mem2reg),cgscc(inline),function(loop-mssa(licm))",
  ]);
});
