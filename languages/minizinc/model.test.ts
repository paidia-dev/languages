import { describe, expect, test } from "vitest";
import { readLibrary } from "./library.ts";
import { readModel } from "./model.ts";

const MODEL = `% How many
int: n = 4; % queens
enum Colour = { Red, Green };
array[1..n] of var 1..n: row :: output;
/* Whether they
   attack. */
predicate attack(var int: a, set of int: s) = a in s;
constraint forall (i in 1..n) (row[i] > 0);
function var int: twice(var int: x) = 2 * x;
any: d = twice(row[1]);
solve satisfy;
`;

describe("what a model declares", () => {
  test("names, kinds, signatures and the comments beside them", () => {
    expect(
      readModel(MODEL).map(({ name, kind, signature, comment, members }) => [
        name,
        kind,
        signature,
        comment,
        members,
      ]),
    ).toEqual([
      ["n", "parameter", "int: n", "How many", []],
      ["Colour", "type", "enum Colour", "", ["Red", "Green"]],
      ["row", "variable", "array[1..n] of var 1..n: row", "", []],
      [
        "attack",
        "function",
        "predicate attack(var int: a, set of int: s)",
        "Whether they\n   attack.",
        ["a", "s"],
      ],
      ["twice", "function", "function var int: twice(var int: x)", "", ["x"]],
      ["d", "variable", "any: d", "", []],
    ]);
  });

  test("an unfinished model is read as far as it goes", () => {
    expect(readModel('int: n;\nconstraint sum(x in (\n"open').map((d) => d.name)).toEqual(["n"]);
  });
});

describe("the documentation of the library", () => {
  test("a comment is Markdown for each name it stands above", () => {
    const docs = readLibrary({
      "all_different.mzn": `/** @group globals
  The elements of \\a xs are different: \\( x_i \\neq x_j \\).
  @param xs: the elements
*/
predicate all_different(array [int] of var int: xs, ) = true;
predicate alldifferent(array [int] of var int: xs) = true;
`,
      "stdlib/stdlib_math.mzn": `/** @group stdlib Return \\a x */
function int: same(int: x) :: promise_total = x;
function int: hidden(int: x) = x;
`,
    });
    const text = "The elements of `xs` are different: `x_i ≠ x_j`.\n\n- `xs`: the elements";
    expect(docs).toEqual({
      all_different: {
        signatures: ["predicate all_different(array [int] of var int: xs)"],
        text,
        include: "all_different.mzn",
      },
      alldifferent: {
        signatures: ["predicate alldifferent(array [int] of var int: xs)"],
        text,
        include: "all_different.mzn",
      },
      same: { signatures: ["function int: same(int: x)"], text: "Return `x`" },
    });
  });
});
