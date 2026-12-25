/**
 * Linear logic: classical, intuitionistic, affine, with Mix, cyclic and the
 * Lambek calculus, propositional and first-order. A cell is one sequent,
 * `A, A -o B |- B` (the framework's docs/plan.md D37).
 *
 *   run       the verdict, then the proof as a tree, or why there is none
 *   steps     the proof built step by step: a button per rule that applies
 *   net       the proof net, where the sequent has one (unit-free MLL and MELL)
 *   term      the λ-term of an intuitionistic proof
 *   drawing   the proof as SVG
 *   export    the proof as LaTeX, Typst and Rocq, and as text
 */
import type { Item } from "@paidia/protocol";
import type { Doc } from "./document.ts";
import { inferencesOf, treeOf } from "./derivation.ts";
import { linearLogic as vocabulary } from "./fragments.ts";
import { code, diagnosticsOf, exported, failureItems, svg, text, tree } from "./items.ts";
import { remembered } from "./remembered.ts";
import {
  act,
  type Adapter,
  type Button,
  byDeduxit,
  type Candidate,
  type Choices,
  releaseSessions,
  resetSessions,
  startSession,
  type View,
} from "./steps.ts";
import type { Context, Produced, Suite, TokenDoc } from "./suite.ts";
import {
  attempt,
  call,
  callText,
  deduxit,
  descriptionOf,
  Failure,
  type Outcome,
  SETTINGS,
  type Started,
} from "./wasm.ts";

export const tokens: TokenDoc[] = [
  {
    symbols: ["*", "⊗"],
    title: "tensor",
    meaning: "`A * B`: both, each from its own part of the resources.",
  },
  {
    symbols: ["par", "|", "⅋"],
    title: "par",
    meaning: "`A par B`: the dual of tensor. `A -o B` is `~A par B`.",
  },
  {
    symbols: ["&"],
    title: "with",
    meaning: "`A & B`: one of the two, chosen by whoever uses it.",
  },
  {
    symbols: ["+", "⊕"],
    title: "plus",
    meaning: "`A + B`: one of the two, chosen by whoever gives it.",
  },
  {
    symbols: ["-o", "⊸"],
    title: "linear implication",
    meaning: "`A -o B`: spend an A to get a B. Groups to the right.",
  },
  {
    symbols: ["!"],
    title: "of course",
    meaning: "`!A`: as many copies of A as needed, none included.",
  },
  { symbols: ["?"], title: "why not", meaning: "`?A`: the dual of `!`." },
  { symbols: ["~", "^"], title: "negation", meaning: "`~A` or `A^`: the dual of A." },
  { symbols: ["1"], title: "one", meaning: "`1`: the unit of tensor." },
  { symbols: ["bot", "⊥"], title: "bottom", meaning: "`bot`: the unit of par." },
  { symbols: ["top", "⊤"], title: "top", meaning: "`top`: the unit of with." },
  { symbols: ["0"], title: "zero", meaning: "`0`: the unit of plus." },
  {
    symbols: ["forall", "∀"],
    title: "universal quantifier",
    meaning: "`forall x. A`: for every x. Binds as far right as it can.",
  },
  {
    symbols: ["exists", "∃"],
    title: "existential quantifier",
    meaning: "`exists x. A`: for some x.",
  },
  {
    symbols: ["|-", "⊢"],
    title: "turnstile",
    meaning: "`A, B |- C`: C follows from A and B, each used once. Either side may be empty.",
  },
  {
    symbols: ["\\"],
    title: "left division",
    meaning: "`A \\ B` (the Lambek calculus): gives B from an A on its left.",
  },
  {
    symbols: ["/"],
    title: "right division",
    meaning: "`B / A` (the Lambek calculus): gives B from an A on its right.",
  },
];

const statementOf = (doc: Doc, mode: string) =>
  deduxit.workspace_statement("linear", doc.body, mode, SETTINGS);

function check(doc: Doc, mode: string): Failure | undefined {
  const result = attempt(() => statementOf(doc, mode));
  return result instanceof Failure ? result : undefined;
}

interface Goal {
  goal: number;
  formulas: { text: string }[];
}

/** The goals, a negated atom written as the drawings write it: A⊥, where deduxit's view has ~A. */
const goalsOf = (view: View): Goal[] =>
  (view["goals"] as Goal[]).map(({ goal, formulas }) => ({
    goal,
    formulas: formulas.map(({ text }) => ({
      text: text.replace(/~([\p{L}\p{N}_']+(?:\((?:[^()]|\([^()]*\))*\))?)/gu, "$1⊥"),
    })),
  }));

/** The subsets of `items`, smallest first, at most `limit` of them. */
function subsets(items: number[], limit: number): number[][] {
  const found: number[][] = [];
  const total = 2 ** items.length;
  for (let mask = 0; mask < total && found.length < limit; mask++)
    found.push(items.filter((_, i) => (mask >> i) & 1));
  return found;
}

/** A split step's title: the formula, and the formulas that go to the left premise. */
const splitTitle = (rule: string, g: Goal, position: number, left: number[]) =>
  `${rule} on ${g.formulas[position]?.text}, left: ${left.length ? left.map((i) => g.formulas[i]?.text).join(", ") : "nothing"}`;

const adapter: Adapter = {
  ...byDeduxit("linear"),
  drawing: (session) => deduxit.draw(session, SETTINGS),
  choices: (session, view, goal): Choices => {
    const g = goalsOf(view).find((x) => x.goal === goal);
    if (!g) return { buttons: [], refused: [] };
    const buttons: Button[] = [];
    const refused: string[] = [];
    g.formulas.forEach((formula, position) => {
      const candidates = attempt(() =>
        call<Candidate[]>(() =>
          deduxit.candidates("linear", session, goal, JSON.stringify({ position }), SETTINGS),
        ),
      );
      if (candidates instanceof Failure) return;
      for (const c of candidates) {
        if (c.status === "refused") {
          refused.push(`${c.rule} on ${formula.text}: ${c.refusal?.message ?? "refused"}`);
          continue;
        }
        if (c.needs === "split") {
          const before = buttons.length;
          // ⊗ and Mix: which of the other formulas go to the left premise.
          const others = g.formulas.map((_, i) => i).filter((i) => i !== position);
          for (const left of subsets(others, 32)) {
            const step = { position, rule: c.rule, left };
            const passes = attempt(() =>
              deduxit.split_passes(session, goal, JSON.stringify(step), SETTINGS),
            );
            if (passes === true)
              buttons.push({ title: splitTitle(c.rule, g, position, left), step });
          }
          if (buttons.length === before)
            refused.push(
              `${c.rule} on ${formula.text}: ${2 ** others.length > 32 ? "none of the first 32 splits of the other formulas passes deduxit's split test; the search can close the goal" : "no split of the other formulas passes deduxit's split test"}`,
            );
        } else
          buttons.push({ title: `${c.rule} on ${formula.text}`, step: { position, rule: c.rule } });
      }
    });
    return { buttons, refused };
  },
  title: (view, goal, step) => {
    const g = goalsOf(view).find((x) => x.goal === goal);
    const { position, rule, left } = step as { position: number; rule: string; left?: number[] };
    if (!g) return rule;
    if (left) return splitTitle(rule, g, position, left);
    return `${rule} on ${g.formulas[position]?.text ?? `formula ${position}`}`;
  },
};

/** Searches for a proof of the cell's sequent; Run's outputs share the last search. */
const decide = remembered(
  (doc: Doc, mode: string) => `${mode}\n${doc.body}`,
  (doc: Doc, mode: string) => {
    const statement = statementOf(doc, mode);
    const started = call<Started<View>>(() => deduxit.start("linear", statement, mode, SETTINGS));
    const closed = call<Started<View>>(() =>
      deduxit.close("linear", JSON.stringify(started.session), 0, SETTINGS),
    );
    return {
      statement,
      session: JSON.stringify(closed.session),
      view: closed.view,
      outcome: closed.outcome as Outcome & {
        fragment?: string;
        engine?: string;
        sequent?: { atoms: string[] };
      },
    };
  },
);

const modeName = (mode: string) =>
  mode === "lambek"
    ? "the Lambek calculus"
    : mode === "lambek-star"
      ? "the Lambek calculus with empty antecedents"
      : `${mode.replaceAll("-", " ")} linear logic`;

function verdictLine(outcome: Outcome & { fragment?: string }, mode: string): string {
  const where = `${modeName(mode)}${outcome.fragment ? ` (${outcome.fragment})` : ""}`;
  switch (outcome.verdict) {
    case "proved":
      return `provable in ${where}`;
    case "unprovable":
      return `unprovable in ${where}`;
    default: {
      const reason = outcome.reason;
      return `unknown in ${where}: the ${reason?.kind.replaceAll("_", " ") ?? "bound"}${reason?.limit === undefined ? "" : ` of ${reason.limit}`} was reached`;
    }
  }
}

/** A refutation in words. */
function refutationLine(outcome: Outcome & { sequent?: { atoms: string[] } }): string | undefined {
  const r = outcome.refutation;
  if (!r) return undefined;
  if (r.kind === "exhausted") return "the search was exhaustive: no proof exists";
  if (r.kind === "unbalanced") {
    const atom = outcome.sequent?.atoms[Number(r["atom"])] ?? "an atom";
    const least = Number(r["least"]);
    const most = Number(r["most"]);
    return `the literals of ${atom} cannot pair up: positive occurrences exceed negative ones by ${least === most ? least : `${least} to ${most}`}, and a proof needs 0`;
  }
  const rest = Object.entries(r)
    .filter(([k]) => k !== "kind")
    .map(([k, v]) => `${k} ${JSON.stringify(v)}`)
    .join(", ");
  return `refuted (${r.kind.replaceAll("_", " ")}${rest ? `: ${rest}` : ""})`;
}

/** Run's verdict: one line, and why the sequent is unprovable where deduxit says (D56). */
async function run({ doc, fragment }: Context): Promise<Produced> {
  const found = attempt(() => decide(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: failureItems(found, doc) };
  const { outcome } = found;
  const items: Item[] = [text(verdictLine(outcome, fragment))];
  if (outcome.verdict === "unprovable") {
    const why = refutationLine(outcome);
    if (why) items.push(text(why));
  }
  return { status: "ok", items };
}

/** Run's proof: the derivation found, as a tree. */
async function proof({ doc, fragment }: Context): Promise<Produced> {
  const found = attempt(() => decide(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: diagnosticsOf(found, doc) };
  const { outcome, session } = found;
  if (outcome.verdict !== "proved")
    return { status: "ok", items: [text(`no proof: ${verdictLine(outcome, fragment)}`)] };
  const drawn = attempt(() => callText(() => deduxit.draw(session, SETTINGS)));
  const tree_ = drawn instanceof Failure ? undefined : treeOf(inferencesOf(descriptionOf(drawn)));
  return { status: "ok", items: [tree_ ? tree(tree_) : text("the proof has no drawing")] };
}

async function steps({ doc, fragment }: Context): Promise<Produced> {
  const statement = attempt(() => statementOf(doc, fragment));
  if (statement instanceof Failure) return { status: "error", items: failureItems(statement, doc) };
  const started = attempt(() => startSession(adapter, statement, fragment));
  if (started instanceof Failure) return { status: "error", items: failureItems(started, doc) };
  return { status: "ok", items: started.items };
}

function proved(doc: Doc, mode: string) {
  const found = decide(doc, mode);
  return found.outcome.verdict === "proved" ? found : undefined;
}

function net({ doc, fragment }: Context): Produced {
  const found = attempt(() => decide(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: failureItems(found, doc) };
  if (found.outcome.verdict !== "proved")
    return {
      status: "ok",
      items: [text(verdictLine(found.outcome, fragment)), text("no proof, no proof net")],
    };
  const drawn = attempt(() => callText(() => deduxit.draw_net(found.session, SETTINGS)));
  if (drawn instanceof Failure)
    return { status: "ok", items: [text(`no proof net: ${drawn.message}`)] };
  return { status: "ok", items: [text(descriptionOf(drawn)), svg(drawn)] };
}

function lambdaTerm({ doc, fragment }: Context): Produced {
  const found = attempt(() => decide(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: failureItems(found, doc) };
  if (found.outcome.verdict !== "proved")
    return {
      status: "ok",
      items: [text(verdictLine(found.outcome, fragment)), text("no proof, no λ-term")],
    };
  const termed = attempt(() =>
    call<{ judgement?: string; error?: { message: string } }>(() =>
      deduxit.term(found.session, SETTINGS),
    ),
  );
  if (termed instanceof Failure)
    return { status: "ok", items: [text(`no λ-term: ${termed.message}`)] };
  if (termed.error) return { status: "ok", items: [text(termed.error.message)] };
  return { status: "ok", items: [code(termed.judgement ?? "", "text")] };
}

function drawing({ doc, fragment }: Context): Produced {
  const found = attempt(() => proved(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: failureItems(found, doc) };
  if (!found) return { status: "ok", items: [text("nothing to draw: there is no proof")] };
  return { status: "ok", items: [svg(callText(() => deduxit.draw(found.session, SETTINGS)))] };
}

function exports({ doc, fragment }: Context): Produced {
  const found = attempt(() => proved(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: failureItems(found, doc) };
  if (!found) return { status: "ok", items: [text("there is no proof to export")] };
  return {
    status: "ok",
    items: exported(["text", "latex", "typst", "rocq"], (format) =>
      deduxit.export_as(found.session, format, SETTINGS),
    ),
  };
}

export const linear: Suite = {
  vocabulary,
  holds: "one sequent",
  tokens: () => tokens,
  check,
  produce: { run, proof, steps, net, term: lambdaTerm, drawing, export: exports },
  action: ({ action, args }) => act(action, args),
  release: releaseSessions,
  reset: resetSessions,
};
