/** clingo's own words, for hover and completion: how each is written and what it does. */

export interface Doc {
  usage: string;
  text: string;
}

const entries: [name: string, usage: string, text: string][] = [
  [
    "#show",
    "#show p/2.\n#show f(X) : p(X,Y).",
    "What an answer set shows: the atoms of a predicate, or a term for each way the condition holds. With one `#show`, the rest is hidden. `#show.` hides everything.",
  ],
  [
    "#const",
    "#const n = 8.",
    "A constant of the program. The argument `-c n=9` replaces its value.",
  ],
  [
    "#minimize",
    "#minimize { W@P,T : p(T,W) }.",
    "Prefers the answer sets with the smallest sum of the weights `W`, one for each different tuple. A higher priority `P` counts first.",
  ],
  [
    "#maximize",
    "#maximize { W@P,T : p(T,W) }.",
    "Prefers the answer sets with the largest sum of the weights `W`, one for each different tuple. clingo prints the sum with a minus, as it minimises it.",
  ],
  ["#count", "N = #count { X : p(X) }", "How many different tuples there are."],
  [
    "#sum",
    "S = #sum { W,X : p(X,W) }",
    "The sum of the first term of each different tuple. Add what tells the tuples apart, or equal weights count once.",
  ],
  ["#sum+", "S = #sum+ { W,X : p(X,W) }", "As `#sum`, but negative weights are left out."],
  [
    "#min",
    "M = #min { W : p(W) }",
    "The smallest first term of the tuples; `#sup` if there is none.",
  ],
  [
    "#max",
    "M = #max { W : p(W) }",
    "The largest first term of the tuples; `#inf` if there is none.",
  ],
  [
    "#external",
    "#external p(X) : q(X). [false]",
    "Atoms that no rule needs to define: a script gives them a value. Without one, the value in brackets holds, or false.",
  ],
  [
    "#defined",
    "#defined p/2.",
    "Says that a predicate may have no rule, so that clingo does not warn about it.",
  ],
  [
    "#project",
    "#project p/2.",
    "With `--project`, answer sets that agree on these atoms count as one.",
  ],
  [
    "#heuristic",
    "#heuristic p(X) : q(X). [W@P,true]",
    "Advice for the search, with `--heuristic=Domain`: which atoms to decide first, and how.",
  ],
  ["#edge", "#edge (X,Y) : arc(X,Y).", "An edge of a graph that must have no cycle."],
  [
    "#include",
    "#include <incmode>.",
    "Adds another file. Here only `<incmode>`, which clingo brings, can be included: there are no other files.",
  ],
  [
    "#program",
    "#program step(t).",
    "The rules from here on belong to this part of the program, which `<incmode>` or a script grounds. The part at the start is `base`.",
  ],
  [
    "#script",
    "#script (lua)\nfunction f(x) return x end\n#end.",
    "Functions for the program, called as `@f(X)`, or a `main` that drives the search. Lua only: there is no Python here.",
  ],
  ["#end", "#end.", "Ends a `#script`."],
  [
    "#theory",
    "#theory name { … }.",
    "The grammar of theory atoms, which begin with `&`. They need a solver that knows the theory; clingo alone does not.",
  ],
  ["#true", "#true", "Always holds."],
  ["#false", "#false", "Never holds. `#false :- p.` is the same as `:- p.`"],
  ["#inf", "#inf", "The smallest term, below every number."],
  ["#sup", "#sup", "The largest term."],
  [
    "not",
    "not p(X)",
    "Holds if the atom has no reason to hold (default negation). A variable must also occur in a condition without `not`.",
  ],
  [
    ":-",
    "head :- body.",
    "If: the head holds when every condition of the body does. Without a head, the body must not hold.",
  ],
  [
    ":~",
    ":~ p(X,W). [W@P,X]",
    "A weak constraint: each way the body holds costs the weight `W`. The answer sets with the least cost are the best.",
  ],
  ["..", "1..n", "Every whole number from the first to the last."],
  [
    "{",
    "{ p(X) : q(X) } = 1",
    "A choice: any of these atoms may hold. The bounds beside the braces say how many.",
  ],
  [
    "@",
    "[W@P]   @f(X)",
    "Before a number, the priority of a weight. Before a name, a function of a `#script`.",
  ],
];

export const DOCS = new Map<string, Doc>(
  entries.map(([name, usage, text]) => [name, { usage, text }]),
);

/** Other spellings. */
export const SAME: Record<string, string> = {
  "#minimise": "#minimize",
  "#maximise": "#maximize",
  "#supremum": "#sup",
  "#infimum": "#inf",
};
