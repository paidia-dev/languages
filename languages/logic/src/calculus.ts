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
 * in the other calculi a derivation is built by hand with `steps`. What has a
 * proof without the classical rule of the calculus is shown that one.
 */
import type { Item } from "@paidia/protocol";
import type { Doc } from "./document.ts";
import { inferencesOf, treeOf } from "./derivation.ts";
import { calculus as vocabulary } from "./fragments.ts";
import { diagnosticsOf, exported, failureItems, svg, text, tree } from "./items.ts";
import {
  eliminations,
  intuitionistically,
  plainHint,
  type RulesSession,
  takeOver,
} from "./natural.ts";
import { tokens as linearTokens } from "./linear.ts";
import { tokens as ordinaryTokens } from "./ordinary.ts";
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
  FITCH,
  SETTINGS,
  type Started,
} from "./wasm.ts";

/** The connectives in natural deduction, by their rules. */
const byRules: TokenDoc[] = [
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

const signs: TokenDoc[] = [
  { symbols: ["T"], title: "true", meaning: "`T A`: A is true on this branch." },
  { symbols: ["F"], title: "false", meaning: "`F A`: A is false on this branch." },
];

/** Where LL's rule file reads less than the suite of linear logic. */
const oneSided: TokenDoc[] = [
  { symbols: ["par", "⅋"], title: "par", meaning: "`A par B`: the dual of tensor." },
  { symbols: ["~"], title: "negation", meaning: "`~a`: the dual of the atom a." },
];

/** The tokens of a calculus: those of its logic whose connectives its rule file has. */
function tokensOf(name: string): TokenDoc[] {
  const { connectives, sequent } = call<{
    connectives: { name: string }[];
    sequent: { mark?: string }[];
  }>(() => deduxit.rules_calculus(name));
  const known = new Set(connectives.map((c) => c.name));
  // Assumptions are written before a turnstile in natural deduction too.
  if (natural(name) || sequent.some((zone) => zone.mark === "⊢")) known.add("⊢");
  const all = natural(name)
    ? byRules
    : name === "LL"
      ? [...oneSided, ...linearTokens.filter((t) => !oneSided.some((o) => o.title === t.title))]
      : [...ordinaryTokens, ...signs];
  return all.filter((token) => token.symbols.some((symbol) => known.has(symbol)));
}

const TURNSTILE = /\|-|⊢/;

/**
 * What deduxit starts a session from: the cell's text, or a goal with its assumptions. Each of these
 * has blanks for the text before it, so that deduxit names places of the cell.
 */
function statementOf({ body }: Doc, calculus: string): string {
  const turnstile = TURNSTILE.exec(body);
  if (!natural(calculus) || !turnstile) return body;
  const inPlace = (from: number, to?: number) =>
    body.slice(0, from).replace(/\S/g, " ") + body.slice(from, to);
  const assumptions = [...body.slice(0, turnstile.index).matchAll(/[^,]+/g)]
    .filter(([text]) => text.trim() !== "")
    .map(({ index, 0: text }) => inPlace(index, index + text.length));
  return JSON.stringify({
    goal: inPlace(turnstile.index + turnstile[0].length),
    assumptions,
  });
}

function check(doc: Doc, calculus: string): Failure | undefined {
  const refusal = (body: string) => {
    const statement = statementOf({ ...doc, body }, calculus);
    const result = attempt(() => deduxit.start("rules", statement, calculus, SETTINGS));
    return result instanceof Failure ? result : undefined;
  };
  const failure = refusal(doc.body);
  const at = failure?.span?.start ?? 0;
  if (TURNSTILE.exec(doc.body.slice(at))?.index !== 0) return failure;
  // A second turnstile is refused before the text around it is read. With an atom in its place,
  // deduxit says where the text that it belongs to begins.
  const earlier = refusal(`${doc.body.slice(0, at)}x`);
  return (earlier?.span?.start ?? at) < at ? earlier : failure;
}

interface RulesView extends View {
  calculus: { name: string };
  goals: { goal: number; sequent: string; zones: string[][]; hypotheses: string[] }[];
}

const goalOf = (view: View, goal: number) => (view as RulesView).goals.find((g) => g.goal === goal);

/** Whether deduxit searches in a session's calculus: in natural deduction only. */
const searches = (view: View) => natural((view as RulesView).calculus.name);

/** A goal with the assumptions in force, as the statement of a session of its own. */
const aloneOf = (view: View, goal: number): string => {
  const { sequent = "", hypotheses = [] } = goalOf(view, goal) ?? {};
  return JSON.stringify({ goal: sequent, assumptions: hypotheses });
};

const ASSUME = "Use the assumption";

/** What a step needs that no button can ask for, as deduxit names it. */
const needsOf = ({ needs }: Candidate): string[] => (Array.isArray(needs) ? needs : ["a formula"]);

type Closed = Started<RulesView> & { outcome: Outcome };

/** The proof of a statement that needs no classical rule, if there is one. */
function plainProof(statement: string, calculus: string): Closed | undefined {
  const closed = intuitionistically<Closed>(statement, calculus, (session, goal) =>
    deduxit.close("rules", session, goal, SETTINGS),
  );
  return closed?.outcome.verdict === "valid" && closed.view.finished ? closed : undefined;
}

const adapter: Adapter = {
  ...byDeduxit("rules"),
  drawing: (session) => deduxit.rules_draw(session, SETTINGS),
  inForce: (view, goal) => {
    if (!searches(view)) return [];
    const hypotheses = goalOf(view, goal)?.hypotheses ?? [];
    return [
      hypotheses.length > 0
        ? `assumptions in force: ${hypotheses.join(", ")}`
        : "no assumption is in force",
    ];
  },
  choices: (session, view, goal): Choices => {
    const g = goalOf(view, goal);
    const members = g?.zones.flat() ?? [];
    const candidates = attempt(() =>
      call<Candidate[]>(() => deduxit.candidates("rules", session, goal, "{}", SETTINGS)),
    );
    if (candidates instanceof Failure) return { buttons: [], refused: [] };
    const titled = (c: Candidate) =>
      c.at?.length ? `${c.rule} on ${c.at.map((i) => members[i] ?? i).join(", ")}` : c.rule;
    const buttons: Button[] = [];
    const taking: Button[] = [];
    const refused: string[] = [];
    const document = JSON.parse(session) as RulesSession;
    if (g?.hypotheses.includes(g.sequent))
      buttons.push({ title: `${ASSUME} ${g.sequent}`, step: { rule: null } });
    for (const c of candidates) {
      if (c.status === "applies")
        buttons.push({ title: titled(c), step: { rule: c.rule, at: c.at ?? [] } });
      else if (c.status === "refused")
        refused.push(`${titled(c)}: ${c.refusal?.message ?? "refused"}`);
      else if (searches(view)) {
        const found = eliminations(document, goal, c.rule);
        if ("missing" in found)
          refused.push(`${c.rule}: needs ${found.missing}, and no assumption has one in it`);
        else
          for (const given of found.given) {
            const step = { rule: c.rule, at: [], given };
            taking.push({ title: adapter.title(view, goal, step), step });
          }
      } else
        refused.push(
          `${titled(c)}: needs ${needsOf(c).join(", ")} given, which a button cannot ask for`,
        );
    }
    return { buttons: [...buttons, ...taking], refused };
  },
  title: (view, goal, step) => {
    const g = goalOf(view, goal);
    const members = g?.zones.flat() ?? [];
    const { rule, at, given } = step as Step;
    if (rule === null) return `${ASSUME} ${g?.sequent}`;
    const on = at?.length ? ` on ${at.map((i) => members[i] ?? i).join(", ")}` : "";
    const with_ = Object.entries(given ?? {})
      .map(([k, v]) => `${k} = ${v}`)
      .join(", ");
    return `${rule}${on}${with_ ? `, with ${with_}` : ""}`;
  },
  searches,
  apply: (session, goal, step) =>
    (step as Step | null)?.rule === null
      ? deduxit.rules_assume(session, goal, SETTINGS)
      : deduxit.apply("rules", session, goal, JSON.stringify(step), SETTINGS),
  close: (session, view, goal) => {
    const found = plainProof(aloneOf(view, goal), (view as RulesView).calculus.name);
    if (!found) return deduxit.close("rules", session, goal, SETTINGS);
    const goals = view.goals.map((g) => g.goal);
    return takeOver(session, goal, goals, found.session as RulesSession);
  },
  hint: (session, view, goal) => {
    const { name } = (view as RulesView).calculus;
    const found = plainHint<{ outcome: Outcome }>(JSON.parse(session) as RulesSession, goal, name);
    return found?.outcome.verdict === "valid"
      ? JSON.stringify(found)
      : deduxit.hint("rules", session, goal, SETTINGS);
  },
};

/** A step of deduxit's: the rule `null` closes the goal by an assumption in force. */
interface Step {
  rule: string | null;
  at?: number[];
  given?: Record<string, string>;
}

/**
 * The search's answer for the cell, or that the calculus has none; Run's outputs share the last.
 * `session` is the finished derivation where there is one.
 */
const searched = remembered(
  (doc: Doc, calculus: string) => `${calculus}\n${doc.body}`,
  (doc: Doc, calculus: string): { searchless: true } | { outcome: Outcome; session: string } => {
    const statement = statementOf(doc, calculus);
    const started = call<Started<RulesView>>(() =>
      deduxit.start("rules", statement, calculus, SETTINGS),
    );
    if (!searches(started.view)) return { searchless: true };
    const found = plainProof(statement, calculus);
    if (found) {
      // The same derivation in the calculus of the cell, which has all rules of the smaller one.
      const { calculus: rules } = started.session as RulesSession;
      const session = { ...(found.session as RulesSession), calculus: rules };
      return { outcome: found.outcome, session: JSON.stringify(session) };
    }
    const closed = call<Closed>(() =>
      deduxit.close(
        "rules",
        JSON.stringify(started.session),
        started.view.goals[0]?.goal ?? 0,
        SETTINGS,
      ),
    );
    return { outcome: closed.outcome, session: JSON.stringify(closed.session) };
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
  const said = "searchless" in found ? searchless(fragment) : verdictOf(found.outcome, fragment);
  return { status: "ok", items: [text(said)] };
}

/** The finished derivation of a cell, or what an output that shows it answers instead. */
function derived(
  { doc, fragment }: Context,
  failed: typeof failureItems,
  none: string,
): { session: string } | { status: "ok" | "error"; items: Item[] } {
  const found = attempt(() => searched(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: failed(found, doc) };
  if ("searchless" in found) return { status: "ok", items: [text(searchless(fragment))] };
  if (found.outcome.verdict !== "valid")
    return { status: "ok", items: [text(`${none}: ${verdictOf(found.outcome, fragment)}`)] };
  return { session: found.session };
}

/** Run's proof: the derivation the search found, as a tree. */
async function proof(context: Context): Promise<Produced> {
  const found = derived(context, diagnosticsOf, "no proof");
  if ("items" in found) return found;
  const drawn = attempt(() => callText(() => deduxit.rules_draw(found.session, SETTINGS)));
  const tree_ = drawn instanceof Failure ? undefined : treeOf(inferencesOf(descriptionOf(drawn)));
  return { status: "ok", items: [tree_ ? tree(tree_) : text("the derivation has no drawing")] };
}

async function steps({ doc, fragment }: Context): Promise<Produced> {
  const statement = statementOf(doc, fragment);
  const started = attempt(() => startSession(adapter, statement, fragment));
  if (started instanceof Failure) return { status: "error", items: failureItems(started, doc) };
  return { status: "ok", items: started.items };
}

function drawing(context: Context): Produced {
  const found = derived(context, failureItems, "nothing to draw");
  if ("items" in found) return found;
  return {
    status: "ok",
    items: [svg(callText(() => deduxit.rules_draw(found.session, SETTINGS)))],
  };
}

function fitch(context: Context): Produced {
  const found = derived(context, failureItems, "nothing to draw");
  if ("items" in found) return found;
  const drawn = attempt(() => callText(() => deduxit.rules_draw(found.session, FITCH)));
  if (drawn instanceof Failure)
    return { status: "ok", items: [text(`no Fitch proof: ${drawn.message}`)] };
  return { status: "ok", items: [text(descriptionOf(drawn)), svg(drawn)] };
}

function exports(context: Context): Produced {
  const found = derived(context, failureItems, "nothing to export");
  if ("items" in found) return found;
  return {
    status: "ok",
    items: exported(["latex", "typst"], (format) =>
      deduxit.rules_export(found.session, format, SETTINGS),
    ),
  };
}

export const calculusSuite: Suite = {
  vocabulary,
  holds: "one judgement",
  tokens: tokensOf,
  check,
  produce: { run, proof, steps, drawing, fitch, export: exports },
  action: ({ action, args }) => act(action, args),
  release: releaseSessions,
  reset: resetSessions,
};
