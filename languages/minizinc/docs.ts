/** MiniZinc's own words, for hover and completion. Its functions are in its library (library.ts). */

export interface Doc {
  usage: string;
  text: string;
}

const entries: [name: string, usage: string, text: string][] = [
  [
    "var",
    "var 1..9: x;",
    "A decision variable: the solver looks for its value, within the set or type given.",
  ],
  [
    "par",
    "par int: n = 4;",
    "A parameter: its value is known before solving. `par` may be left out.",
  ],
  ["constraint", "constraint x + y < 10;", "What must hold in every solution."],
  [
    "solve",
    "solve satisfy;\nsolve minimize cost;",
    "What is asked for: any solution, or the one with the least or the greatest value. A model has one solve item.",
  ],
  ["satisfy", "solve satisfy;", "Asks for any solution. The argument `-a` asks for all."],
  [
    "minimize",
    "solve minimize cost;",
    "Asks for the solution with the least value of the expression.",
  ],
  [
    "maximize",
    "solve maximize profit;",
    "Asks for the solution with the greatest value of the expression.",
  ],
  [
    "output",
    'output ["x = \\(x)\\n"];',
    "What is printed for each solution: a list of strings. `\\(…)` puts a value into a string. Without it, every variable is printed.",
  ],
  [
    "include",
    'include "alldifferent.mzn";',
    'Adds a file of the library. `include "globals.mzn"` adds all global constraints. There are no other files here.',
  ],
  [
    "enum",
    "enum Colour = { Red, Green, Blue };",
    "A type with the values named. Its values may also come from the data: `enum Colour;`",
  ],
  ["type", "type Point = tuple(int, int);", "A name for a type."],
  [
    "array",
    "array[1..n] of var int: x;",
    "An array: the set of indices, then the type of the elements. Several index sets, with commas, give several dimensions.",
  ],
  ["of", "array[1..n] of int: a;", "Stands before the type of the elements of an array or a set."],
  ["set", "set of int: S = {1, 3, 5};", "A set. `var set of 1..9: S` is one the solver chooses."],
  ["opt", "var opt 1..9: x;", "The value may be absent, written `<>`."],
  ["int", "int: n;", "A whole number."],
  ["float", "var 0.0..1.0: f;", "A number with a fraction."],
  ["bool", "var bool: b;", "`true` or `false`."],
  ["string", "string: name;", "Text. There are no variables of it."],
  ["tuple", "tuple(int, bool): t = (1, true);", "Several values in one; `t.1` is the first."],
  [
    "record",
    "record(int: x, int: y): p = (x: 1, y: 2);",
    "Several values with names; `p.x` is one.",
  ],
  ["any", "any: x = a + b;", "The type of the value."],
  ["ann", "ann: strategy;", "An annotation: advice for the solver, written after `::`."],
  [
    "where",
    "forall (i, j in 1..n where i < j) (x[i] != x[j])",
    "Keeps the combinations that the condition holds for.",
  ],
  [
    "in",
    "i in 1..n",
    "Takes each value of a set or an array in turn, or tests whether a value is in a set.",
  ],
  ["if", "if x > 0 then 1 else 0 endif", "One of several expressions, by a condition."],
  ["then", "if x > 0 then 1 else 0 endif", "The expression when the condition holds."],
  ["else", "if x > 0 then 1 else 0 endif", "The expression when the condition does not hold."],
  ["elseif", "if a then 1 elseif b then 2 else 3 endif", "A further condition."],
  ["endif", "if x > 0 then 1 else 0 endif", "Ends an `if`."],
  ["let", "let { var int: d = x - y } in d * d", "Names used in one expression only."],
  [
    "predicate",
    "predicate before(var int: a, var int: b) = a < b;",
    "A constraint with a name and arguments.",
  ],
  [
    "function",
    "function var int: twice(var int: x) = 2 * x;",
    "An expression with a name and arguments.",
  ],
  ["test", "test even(int: x) = x mod 2 = 0;", "A function on parameters that gives a `bool`."],
  ["annotation", "annotation mine(int: x);", "Declares an annotation."],
  ["div", "7 div 2", "Division of whole numbers, rounded towards zero."],
  ["mod", "7 mod 2", "The remainder of a division of whole numbers."],
  ["not", "not b", "True if the condition is false."],
  ["xor", "a xor b", "True if exactly one of the two is."],
  ["union", "A union B", "The set of what is in either."],
  ["intersect", "A intersect B", "The set of what is in both."],
  ["diff", "A diff B", "The set of what is in the first and not in the second."],
  ["symdiff", "A symdiff B", "The set of what is in exactly one of the two."],
  ["subset", "A subset B", "Whether all of the first set is in the second."],
  ["superset", "A superset B", "Whether all of the second set is in the first."],
  ["true", "true", "Always holds."],
  ["false", "false", "Never holds."],
];

export const DOCS = new Map<string, Doc>(
  entries.map(([name, usage, text]) => [name, { usage, text }]),
);
