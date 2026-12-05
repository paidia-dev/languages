/**
 * Calculi given as rule files: natural deduction (NJ, NK, NM and variants), the
 * sequent calculi LK, LJ, LM and LL, and signed tableaux. A cell is a formula
 * of the calculus, or `a, b |- c` for a natural deduction from the
 * assumptions a and b (the framework's docs/plan.md D37).
 *
 *   run       natural deduction: the verdict and the proof found, as a tree
 *   steps     the derivation built step by step, a button per rule that applies
 *   drawing   the derivation as SVG, as a tree
 *   fitch     the same as a Fitch proof, in SVG (natural deduction)
 *   export    the derivation as LaTeX and Typst
 *
 * deduxit searches for proofs in the natural deduction files it ships only;
 * the other calculi are built by hand with `steps`.
 */
import type { Item } from "@code-playgrounds/protocol";
import type { Doc } from "./document.ts";
import { inferencesOf, treeOf } from "./derivation.ts";
import { calculus as vocabulary } from "./fragments.ts";
import { code, diagnosticsOf, failureItems, svg, text, tree } from "./items.ts";
import { remembered } from "./remembered.ts";
import {
  act,
  type Adapter,
  type Button,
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

const tokens: TokenDoc[] = [
  {
    symbols: ["->", "→"],
    title: "implication",
    meaning: "`A -> B`: introduced by `→I` (assume A, derive B), eliminated by `→E`.",
  },
  {
    symbols: ["/\\", "∧"],
    title: "conjunction",
    meaning: "`A /\\ B`: introduced by `∧I`, eliminated by `∧E₁` and `∧E₂`.",
  },
  {
    symbols: ["\\/", "∨"],
    title: "disjunction",
    meaning: "`A \\/ B`: introduced by `∨I₁`, `∨I₂`, eliminated by `∨E` (two subproofs).",
  },
  {
    symbols: ["~", "¬"],
    title: "negation",
    meaning: "`~A`: introduced by `¬I` (assume A, derive ⊥), eliminated by `¬E`.",
  },
  { symbols: ["<->", "↔"], title: "equivalence", meaning: "`A <-> B`: both directions." },
  { symbols: ["true", "⊤"], title: "truth", meaning: "`true`: introduced by `⊤I`." },
  {
    symbols: ["false", "⊥"],
    title: "falsity",
    meaning: "`false`: from it anything follows (`⊥E`, ex falso).",
  },
  {
    symbols: ["|-", "⊢"],
    title: "turnstile",
    meaning: "`a, b |- c`: derive c from the assumptions a and b.",
  },
];

/** Whether the calculus is natural deduction, with a formula as its judgement. */
const natural = (calculus: string) => /^N/.test(calculus);

/** What deduxit starts a session from: the cell's text, or a goal with its assumptions. */
function statementOf(doc: Doc, calculus: string): string {
  const body = doc.body.trim();
  const turnstile = /\|-|⊢/.exec(body);
  if (!natural(calculus) || !turnstile) return body;
  const assumptions = body
    .slice(0, turnstile.index)
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  return JSON.stringify({
    goal: body.slice(turnstile.index + turnstile[0].length).trim(),
    assumptions,
  });
}

function check(doc: Doc, calculus: string): Failure | undefined {
  const result = attempt(() =>
    deduxit.start("rules", statementOf(doc, calculus), calculus, SETTINGS),
  );
  return result instanceof Failure ? result : undefined;
}

interface RulesView extends View {
  goals: { goal: number; sequent: string; zones: string[][] }[];
}

const adapter: Adapter = {
  suite: "rules",
  drawing: (session) => deduxit.rules_draw(session, SETTINGS),
  goalText: (view, goal) => (view as RulesView).goals.find((g) => g.goal === goal)?.sequent ?? "",
  choices: (session, view, goal): Choices => {
    const g = (view as RulesView).goals.find((x) => x.goal === goal);
    const members = g?.zones.flat() ?? [];
    const candidates = attempt(() =>
      call<Candidate[]>(() => deduxit.candidates("rules", session, goal, "{}", SETTINGS)),
    );
    if (candidates instanceof Failure) return { buttons: [], refused: [] };
    const titled = (c: Candidate) =>
      c.at?.length ? `${c.rule} on ${c.at.map((i) => members[i] ?? i).join(", ")}` : c.rule;
    const buttons: Button[] = [];
    const refused: string[] = [];
    for (const c of candidates) {
      if (c.status === "applies")
        buttons.push({ title: titled(c), step: { rule: c.rule, at: c.at ?? [] } });
      else if (c.status === "refused")
        refused.push(`${titled(c)}: ${c.refusal?.message ?? "refused"}`);
      else
        refused.push(
          `${titled(c)}: needs ${Array.isArray(c.needs) ? c.needs.join(", ") : "a formula"} given, which a button cannot ask for; the hint and the search give it`,
        );
    }
    return { buttons, refused };
  },
  title: (view, goal, step) => {
    const g = (view as RulesView).goals.find((x) => x.goal === goal);
    const members = g?.zones.flat() ?? [];
    const { rule, at, given } = step as {
      rule: string;
      at?: number[];
      given?: Record<string, string>;
    };
    const on = at?.length ? ` on ${at.map((i) => members[i] ?? i).join(", ")}` : "";
    const with_ = Object.entries(given ?? {})
      .map(([k, v]) => `${k} = ${v}`)
      .join(", ");
    return `${rule}${on}${with_ ? `, with ${with_}` : ""}`;
  },
};

function start(doc: Doc, calculus: string) {
  return call<Started<RulesView>>(() =>
    deduxit.start("rules", statementOf(doc, calculus), calculus, SETTINGS),
  );
}

/** The search's answer for the cell, or why the calculus has none; Run's outputs share the last. */
const searched = remembered(
  (doc: Doc, calculus: string) => `${calculus}\n${doc.body}`,
  (doc: Doc, calculus: string) => {
    const started = start(doc, calculus);
    const goal = started.view.goals[0]?.goal ?? 0;
    const closed = attempt(() =>
      call<Started<RulesView>>(() =>
        deduxit.close("rules", JSON.stringify(started.session), goal, SETTINGS),
      ),
    );
    if (closed instanceof Failure) {
      if (closed.code === "not_applicable") return { searchless: true as const };
      throw closed;
    }
    return { closed };
  },
);

/** The verdict's line for a search's outcome. */
function verdictOf(outcome: Outcome, calculus: string): string {
  if (outcome.verdict === "valid") return `derivable in ${calculus}`;
  return outcome.verdict === "not_valid"
    ? `not derivable in ${calculus}`
    : `unknown in ${calculus}: the ${outcome.reason?.kind.replaceAll("_", " ") ?? "bound"} was reached`;
}

const searchless = (calculus: string) =>
  `${calculus} has no proof search here: build the derivation with the steps output`;

/** Run's verdict: one line (D56). */
async function run({ doc, fragment }: Context): Promise<Produced> {
  const found = attempt(() => searched(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: failureItems(found, doc) };
  if ("searchless" in found) return { status: "ok", items: [text(searchless(fragment))] };
  return { status: "ok", items: [text(verdictOf(found.closed.outcome as Outcome, fragment))] };
}

/** Run's proof: the derivation the search found, as a tree. */
async function proof({ doc, fragment }: Context): Promise<Produced> {
  const found = attempt(() => searched(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: diagnosticsOf(found, doc) };
  if ("searchless" in found) return { status: "ok", items: [text(searchless(fragment))] };
  const outcome = found.closed.outcome as Outcome;
  if (outcome.verdict !== "valid")
    return { status: "ok", items: [text(`no proof: ${verdictOf(outcome, fragment)}`)] };
  const drawn = attempt(() => deduxit.rules_draw(JSON.stringify(found.closed.session), SETTINGS));
  const tree_ = drawn instanceof Failure ? undefined : treeOf(inferencesOf(descriptionOf(drawn)));
  return { status: "ok", items: [tree_ ? tree(tree_) : text("the derivation has no drawing")] };
}

async function steps({ doc, fragment }: Context): Promise<Produced> {
  const statement = statementOf(doc, fragment);
  const started = attempt(() => startSession(adapter, statement, fragment));
  if (started instanceof Failure) return { status: "error", items: failureItems(started, doc) };
  return { status: "ok", items: started.items };
}

/** The derivation as the search found it, or the session as it starts. */
function derived(doc: Doc, calculus: string): { session: string; found: boolean } {
  const started = start(doc, calculus);
  const closed = attempt(() =>
    call<Started<RulesView>>(() =>
      deduxit.close(
        "rules",
        JSON.stringify(started.session),
        started.view.goals[0]?.goal ?? 0,
        SETTINGS,
      ),
    ),
  );
  if (closed instanceof Failure || (closed.outcome as Outcome).verdict !== "valid")
    return { session: JSON.stringify(started.session), found: false };
  return { session: JSON.stringify(closed.session), found: true };
}

function drawing({ doc, fragment }: Context): Produced {
  const found = attempt(() => derived(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: failureItems(found, doc) };
  if (!found.found)
    return { status: "ok", items: [text("nothing to draw: no derivation was found")] };
  return {
    status: "ok",
    items: [svg(callText(() => deduxit.rules_draw(found.session, SETTINGS)))],
  };
}

function fitch({ doc, fragment }: Context): Produced {
  const found = attempt(() => derived(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: failureItems(found, doc) };
  if (!found.found)
    return { status: "ok", items: [text("nothing to draw: no derivation was found")] };
  const drawn = attempt(() =>
    callText(() => deduxit.rules_draw(found.session, '{"view":{"layout":"fitch"}}')),
  );
  if (drawn instanceof Failure)
    return { status: "ok", items: [text(`no Fitch proof: ${drawn.message}`)] };
  return { status: "ok", items: [text(descriptionOf(drawn)), svg(drawn)] };
}

function exports({ doc, fragment }: Context): Produced {
  const found = attempt(() => derived(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: failureItems(found, doc) };
  if (!found.found) return { status: "ok", items: [text("there is no derivation to export")] };
  const items: Item[] = [];
  for (const format of ["latex", "typst"]) {
    const written = attempt(() =>
      callText(() => deduxit.rules_export(found.session, format, SETTINGS)),
    );
    if (!(written instanceof Failure)) items.push(code(written, "text", `export-${format}`));
  }
  return { status: "ok", items };
}

export const calculusSuite: Suite = {
  vocabulary,
  tokens,
  check,
  produce: { run, proof, steps, drawing, fitch, export: exports },
  action: ({ action, args }) => act(action, args),
  release: releaseSessions,
  reset: resetSessions,
};
