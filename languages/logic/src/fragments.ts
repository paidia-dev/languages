/**
 * The fragments of each package, and how the words of a `% fragment:` pragma
 * name one (the framework's docs/plan.md D37).
 *
 * A fragment is the logic or calculus a cell is read in. The words may be
 * written as deduxit's names (`intuitionistic-affine`) or as separate words
 * in any order (`affine intuitionistic`). Qualifiers such as `first-order` are
 * allowed and ignored: deduxit reads quantifiers wherever they are written.
 */
import type { Word } from "./document.ts";

export interface Vocabulary {
  /** What the fragment is: `logic`, `mode`, `system`, `calculus`. */
  noun: string;
  /** The names deduxit takes, in the order completion lists them. */
  names: string[];
  /** One line on each name, for hover and completion. */
  detail: Record<string, string>;
  /** Other spellings of a name, by their lower-case form. */
  aliases: Record<string, string>;
  /** Words that name no fragment and are ignored. */
  qualifiers: string[];
  /** Names that are not listed but that deduxit may know (the modal systems `KT4`). */
  open?: RegExp;
}

export type Resolved = { name: string } | { error: string; start: number; end: number };

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}

/**
 * The fragment the words of a pragma name, or `undefined` if there are none
 * (the default stands). `words` empty or all qualifiers: the default.
 */
export function resolve(vocabulary: Vocabulary, words: Word[]): Resolved | undefined {
  const qualifiers = new Set(vocabulary.qualifiers);
  const named = words.filter((w) => !qualifiers.has(w.text.toLowerCase()));
  if (named.length === 0) return undefined;
  const byLower = new Map(vocabulary.names.map((n) => [n.toLowerCase(), n]));
  const lookup = (key: string) => byLower.get(key) ?? vocabulary.aliases[key];
  const lower = named.map((w) => w.text.toLowerCase());
  if (named.length <= 4)
    for (const order of permutations(lower)) {
      const found = lookup(order.join("-")) ?? lookup(order.join(""));
      if (found) return { name: found };
    }
  const joined = lower.join("-");
  const open = vocabulary.open;
  if (open?.test(joined) && named.length === 1)
    return { name: (named[0] as Word).text.toUpperCase() };
  const first = named[0] as Word;
  const last = named[named.length - 1] as Word;
  return {
    error: `unknown ${vocabulary.noun} \`${named.map((w) => w.text).join(" ")}\`: ${vocabulary.names.join(", ")}`,
    start: first.start,
    end: last.end,
  };
}

const first = (names: string[], detail: Record<string, string>, extra: Partial<Vocabulary>) => ({
  names,
  detail,
  aliases: {},
  qualifiers: ["propositional", "first-order", "firstorder"],
  ...extra,
});

/** Ordinary logic. */
export const logic: Vocabulary = {
  noun: "logic",
  ...first(
    ["classical", "intuitionistic", "minimal"],
    {
      classical: "Every formula is true or false: a ∨ ¬a and ¬¬a → a hold. Sequent calculus LK.",
      intuitionistic:
        "A proof of a formula must build it: a ∨ ¬a and ¬¬a → a do not hold in general. LJ.",
      minimal: "Intuitionistic logic in which ⊥ is an ordinary atom: nothing follows from it. LM.",
    },
    {},
  ),
};

/** Linear logic: the modes deduxit's linear suite takes. */
export const linearLogic: Vocabulary = {
  noun: "mode",
  ...first(
    [
      "classical",
      "affine",
      "mix",
      "affine-mix",
      "intuitionistic",
      "intuitionistic-affine",
      "cyclic",
      "lambek",
      "lambek-star",
    ],
    {
      classical: "Classical linear logic: one-sided sequents, ⅋ and ?.",
      affine: "Classical linear logic with weakening: a hypothesis may go unused.",
      mix: "Classical linear logic with Mix: two proofs of separate parts join.",
      "affine-mix": "Classical linear logic with weakening and Mix.",
      intuitionistic: "Intuitionistic linear logic: one formula right of ⊢, written with ⊸.",
      "intuitionistic-affine": "Intuitionistic linear logic with weakening.",
      cyclic: "Cyclic linear logic: the formulas of a sequent keep their order up to rotation.",
      lambek: "The Lambek calculus: ordered hypotheses, with the divisions \\ and /.",
      "lambek-star": "The Lambek calculus with empty antecedents (L*).",
    },
    { aliases: { "lambek*": "lambek-star", ill: "intuitionistic" } },
  ),
};

/** The fifteen modal systems from K to S5. */
export const modalLogic: Vocabulary = {
  noun: "system",
  names: [
    "K",
    "D",
    "T",
    "KB",
    "KDB",
    "B",
    "K4",
    "KD4",
    "S4",
    "K5",
    "KD5",
    "K45",
    "KD45",
    "KB5",
    "S5",
  ],
  detail: {
    K: "The base system: no condition on the worlds a world sees.",
    D: "Serial: every world sees some world. Axiom D, □A → ◇A.",
    T: "Reflexive: every world sees itself. Axiom T, □A → A.",
    KB: "Symmetric: a world is seen by every world it sees. Axiom B, A → □◇A.",
    KDB: "Serial and symmetric.",
    B: "Reflexive and symmetric.",
    K4: "Transitive. Axiom 4, □A → □□A.",
    KD4: "Serial and transitive.",
    S4: "Reflexive and transitive.",
    K5: "Euclidean: a world sees only worlds that see each other. Axiom 5, ◇A → □◇A.",
    KD5: "Serial and Euclidean.",
    K45: "Transitive and Euclidean.",
    KD45: "Serial, transitive and Euclidean.",
    KB5: "Symmetric and Euclidean.",
    S5: "Reflexive, symmetric and transitive: every world sees every world.",
  },
  aliases: { s4: "S4", s5: "S5", kt: "T", ktb: "B", kt4: "S4", kt45: "S5", kt5: "S5" },
  qualifiers: ["propositional", "first-order", "firstorder", "modal"],
  open: /^k[a-z0-9]*$/i,
};

/** The λ-calculi of deduxit's lambda suite. */
export const lambda: Vocabulary = {
  noun: "calculus",
  ...first(
    [
      "system-f",
      "system-f-linear",
      "system-f-affine",
      "simple",
      "linear",
      "affine",
      "untyped",
      "untyped-linear",
      "untyped-affine",
    ],
    {
      "system-f":
        "System F: polymorphic types, /\\X. for a type abstraction, f [a] for an application.",
      "system-f-linear": "System F in which every variable is used exactly once.",
      "system-f-affine": "System F in which every variable is used at most once.",
      simple: "The simply typed λ-calculus: \\x:a. x, with products, sums and an empty type.",
      linear: "The simply typed λ-calculus in which every variable is used exactly once.",
      affine: "The simply typed λ-calculus in which every variable is used at most once.",
      untyped:
        "The untyped λ-calculus: \\x. x x. Terms are reduced, and typed where they have a type.",
      "untyped-linear": "The untyped λ-calculus, each variable used exactly once.",
      "untyped-affine": "The untyped λ-calculus, each variable used at most once.",
    },
    {
      aliases: {
        "simply-typed": "simple",
        simplytyped: "simple",
        stlc: "simple",
        typed: "simple",
        f: "system-f",
        systemf: "system-f",
        "system-f-ll": "system-f-linear",
      },
    },
  ),
};

/** The calculi deduxit ships as rule files. */
export const calculus: Vocabulary = {
  noun: "calculus",
  names: [
    "NK",
    "NJ",
    "NM",
    "NK-DNE",
    "NK-LEM",
    "NJ-defined",
    "NK-defined",
    "NM-defined",
    "LK",
    "LJ",
    "LM",
    "LL",
    "tableau",
  ],
  detail: {
    NK: "Natural deduction for classical logic: NJ with the rule of reductio ad absurdum.",
    NJ: "Natural deduction for intuitionistic logic.",
    NM: "Natural deduction for minimal logic.",
    "NK-DNE": "NK with double-negation elimination as its classical rule.",
    "NK-LEM": "NK with the law of the excluded middle as its classical rule.",
    "NJ-defined": "NJ with ¬ and ↔ defined by → and ⊥.",
    "NK-defined": "NK with ¬ and ↔ defined by → and ⊥.",
    "NM-defined": "NM with ¬ and ↔ defined by → and ⊥.",
    LK: "The sequent calculus of classical logic.",
    LJ: "The sequent calculus of intuitionistic logic.",
    LM: "The sequent calculus of minimal logic.",
    LL: "One-sided linear logic.",
    tableau: "Signed tableaux for classical logic.",
  },
  aliases: {},
  qualifiers: ["propositional", "natural-deduction", "natural", "deduction"],
};
