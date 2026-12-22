import { expect, test } from "vitest";
import { signature, table } from "./names.ts";

const SOURCE = `static const IntrinsicInterface genericIntrinsicFunction[]{
    // Comments go.
    {"all", {{"mask", SameLogical, Rank::array}, OptionalDIM}, SameLogical,
        Rank::dimReduced, IntrinsicClass::transformationalFunction},
    {"max",
        {{"a1", OperandIntOrReal}, {"a2", OperandIntOrReal},
            {"a3", TypePattern{RealType | IntType, KindCode::any}, Rank::elemental,
                Optionality::repeats}},
        OperandIntOrReal},
    {"sum", {{"array", SameNumeric}, MissingDIM, OptionalMASK}, SameNumeric},
    {"random_seed", {{"size", DefaultInt, Rank::scalar, Optionality::optional}}, {}},
};
static const IntrinsicInterface other[]{
    {"other", {}, {}},
};
`;

test("the arguments of Fortran's own procedures are read from Flang's tables", () => {
  const entries = table(SOURCE, "genericIntrinsicFunction");
  expect(entries.map((entry) => `${entry[0]}(${signature(entry)})`)).toEqual([
    "all(mask [, dim])",
    "max(a1, a2 [, ...])",
    "sum(array [, mask])",
    "random_seed([size])",
  ]);
  expect(() => table(SOURCE, "missing")).toThrow("no table missing");
});
