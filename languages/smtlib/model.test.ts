import { expect, test } from "vitest";
import { coreTable, modelTable } from "./model.ts";
import { namedTerms, read } from "./reader.ts";

test("a model's constants, a row each", () => {
  expect(
    modelTable(
      "(\n  (define-fun x () Int\n    (- 3))\n  (define-fun |a b| () (_ BitVec 8)\n    #x0f)\n)\n",
    )?.table,
  ).toEqual({
    columns: ["Symbol", "Sort", "Value"],
    rows: [
      ["x", "Int", "(- 3)"],
      ["|a b|", "(_ BitVec 8)", "#x0f"],
    ],
  });
});

test("the script's order, and the value of what the script defines", () => {
  const model =
    "((define-fun twice () Int (* 2 x)) (define-fun y () Int 2) (define-fun x () Int 1))";
  const asked: string[][] = [];
  const cut = modelTable(
    model,
    [
      { name: "x", defined: false },
      { name: "y", defined: false },
      { name: "twice", defined: true },
    ],
    (terms) => {
      asked.push(terms);
      return "((twice 2))";
    },
  );
  expect(cut?.table.rows).toEqual([
    ["x", "Int", "1"],
    ["y", "Int", "2"],
    ["twice", "Int", "2"],
  ]);
  expect(asked).toEqual([["twice"]]);
});

test("a function, a row for each argument it tells apart and one for the rest", () => {
  const model = `(
  (define-fun f ((x!0 Int) (x!1 Int)) Int
    (ite (and (= x!0 1) (= x!1 2)) 5
    (ite (= x!1 0) 6
      7)))
  (define-fun g ((x!0 Int)) Int
    4)
  (define-fun h ((x!0 Int)) Int
    (ite (> x!0 2) 1 0))
)`;
  expect(modelTable(model)?.table.rows).toEqual([
    ["(f 1 2)", "Int", "5"],
    ["(f _ 0)", "Int", "6"],
    ["(f _ _)", "Int", "7"],
    ["(g x!0)", "Int", "4"],
    ["(h x!0)", "Int", "(ite (> x!0 2) 1 0)"],
  ]);
});

test("nothing to show for an empty model or an error", () => {
  expect(modelTable("(\n)\n")).toBeUndefined();
  expect(modelTable("")).toBeUndefined();
});

test("an unsat core, each name with what it asserts", () => {
  const script = `(assert (! (> x 1) :named low))
(assert (and p (! (< x
  1) :named |too high|)))`;
  const terms = new Map(
    read(script).flatMap(({ node }) =>
      namedTerms(node).map(({ name, term }) => [name.text, script.slice(term.start, term.end)]),
    ),
  );
  expect(coreTable("(low |too high| q (not r))\n", terms)?.table).toEqual({
    columns: ["Name", "Assertion"],
    rows: [
      ["low", "(> x 1)"],
      ["|too high|", "(< x\n  1)"],
      ["q", "assumed"],
      ["(not r)", "assumed"],
    ],
  });
  expect(coreTable("()\n", terms)).toBeUndefined();
});

test("a long table says how many rows it leaves out", () => {
  const cut = coreTable(`(${"a ".repeat(1500)})`, new Map());
  expect([cut?.table.rows.length, cut?.missing]).toEqual([1000, 500]);
});
