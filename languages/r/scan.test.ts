import { describe, expect, it } from "vitest";
import { callAt, declarationOf, scan, sourced, tokens } from "./scan.ts";

const named = (text: string) => scan(text).declarations.map((d) => `${d.kind} ${d.name}`);

describe("tokens", () => {
  it("reads R's strings, raw strings, quoted names and comments", () => {
    const text = 'r"-(a "b" )x)-" `my name` \'it\\\'s\' # no <- comment\n1e-3L %in% x';
    expect(tokens(text).map((t) => `${t.kind} ${t.text}`)).toEqual([
      'string r"-(a "b" )x)-"',
      "name my name",
      "string 'it\\'s'",
      "newline \n",
      "number 1e-3L",
      "operator %in%",
      "name x",
    ]);
  });
});

describe("scan", () => {
  it("finds what a text assigns, also while it is typed", () => {
    expect(named("x <- 1; y = 2\n3 -> z\nfor (i in 1:3) w <<- i\nmean(x, na.rm = TRUE")).toEqual([
      "variable x",
      "variable y",
      "variable z",
      "variable i",
      "variable w",
    ]);
  });
  it("gives a function's arguments", () => {
    const { declarations } = scan("area <- function(w, h = c(1, 2), ...) w * h\nsq <- \\(x) x^2");
    expect(declarations).toMatchObject([
      { name: "area", kind: "function", parameters: ["w", "h = c(1, 2)", "..."] },
      { name: "w", kind: "argument" },
      { name: "h", kind: "argument" },
      { name: "sq", kind: "function", parameters: ["x"] },
      { name: "x", kind: "argument" },
    ]);
  });
  it("gives the columns of a data frame", () => {
    const { declarations } = scan('df <- data.frame(id = 1:2, "b c" = 3:4)\ndf$sum <- df$id + 1');
    expect(declarations).toMatchObject([{ name: "df", members: ["id", "b c", "sum"] }]);
  });
  it("finds the packages", () => {
    expect(scan('library(MASS)\nrequire("nlme")\nlattice::xyplot(y ~ x)').packages).toEqual([
      "MASS",
      "nlme",
      "lattice",
    ]);
  });
  it("takes the last declaration before a use", () => {
    const text = "x <- 1\nx <- 2\nx";
    const { declarations } = scan(text);
    expect(declarationOf(declarations, "x", 14)?.start).toBe(7);
  });
});

describe("callAt", () => {
  const at = (text: string) => callAt(text, text.length);
  it("counts the arguments", () => {
    expect(at("f(1, g(2, 3), ")).toEqual({ name: "f", argument: 2 });
    expect(at("stats::sd(x, na.rm = ")).toEqual({
      name: "stats::sd",
      argument: 1,
      named: "na.rm",
    });
    expect(at("mean(")).toEqual({ name: "mean", argument: 0 });
  });
  it("is nowhere outside a call", () => {
    expect(at("f(1) + ")).toBeUndefined();
    expect(at("x[1, ")).toBeUndefined();
  });
});

it("a text runs the files that its `source()` names, and any where it does not name one", () => {
  const files = [
    { name: "a.R", text: "source('b.R', local = TRUE)" },
    { name: "b.R", text: 'source("a.R")' },
    { name: "c.R", text: "c" },
  ];
  const [a, b, c] = files.map((f) => f.text);
  expect(sourced('source("./a.R") # source(x)', files)).toEqual([a, b]);
  expect(sourced("lapply(list.files(), source)", files)).toEqual([a, b, c]);
  expect(sourced('source("d.R")', files)).toEqual([]);
});
