/**
 * Ordinary logic: classical, intuitionistic and minimal, propositional and
 * first-order, with equality. A cell is one sequent, `a, a -> b |- b`, or a
 * formula alone (the framework's docs/plan.md D37).
 *
 *   run       the verdict, then the proof (LK or LJ) as a tree, or what
 *             refutes the sequent: a Kripke model as a graph and a table, or
 *             a finite structure as a table
 *   steps     the proof built step by step, a button per rule that applies
 *   table     the truth table (propositional). It and the tableau judge in
 *             classical logic, and say so in a cell of another
 *   tableau   the signed tableau (propositional)
 *   drawing   the proof, or the Kripke model, as SVG
 *   export    the proof as LaTeX, Typst and Rocq, and as text
 */
import type { Item, Tree } from "@paidia/protocol";
import type { Doc } from "./document.ts";
import { treeOf, inferencesOf } from "./derivation.ts";
import {
  diagnosticsOf,
  exported,
  failureItems,
  kripkeItems,
  structureItems,
  svg,
  table,
  text,
  tree,
} from "./items.ts";
import {
  type Adapter,
  act,
  type Button,
  byDeduxit,
  type Candidate,
  type Choices,
  startSession,
  type View,
  releaseSessions,
  resetSessions,
} from "./steps.ts";
import { remembered } from "./remembered.ts";
import type { Context, Produced, Suite, TokenDoc } from "./suite.ts";
import { logic as vocabulary } from "./fragments.ts";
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
    symbols: ["->", "→"],
    title: "implication",
    meaning: "`A -> B`: if A then B. Groups to the right.",
  },
  { symbols: ["/\\", "∧"], title: "conjunction", meaning: "`A /\\ B`: both A and B." },
  { symbols: ["\\/", "∨"], title: "disjunction", meaning: "`A \\/ B`: A or B or both." },
  {
    symbols: ["~", "¬"],
    title: "negation",
    meaning: "`~A`: A leads to a contradiction, `A -> false`.",
  },
  { symbols: ["<->", "↔"], title: "equivalence", meaning: "`A <-> B`: A and B imply each other." },
  { symbols: ["true", "⊤"], title: "truth", meaning: "`true`: always holds." },
  {
    symbols: ["false", "⊥"],
    title: "falsity",
    meaning: "`false`: never holds. In minimal logic an atom like any other.",
  },
  {
    symbols: ["forall", "∀"],
    title: "universal quantifier",
    meaning: "`forall x. A`: A holds for every x. Binds as far right as it can.",
  },
  {
    symbols: ["exists", "∃"],
    title: "existential quantifier",
    meaning: "`exists x. A`: A holds for some x.",
  },
  {
    symbols: ["|-", "⊢"],
    title: "turnstile",
    meaning: "`A, B |- C`: C follows from the hypotheses A and B. Either side may be empty.",
  },
  {
    symbols: ["="],
    title: "equality",
    meaning: "`s = t`: the terms s and t are equal. First-order logic with equality.",
  },
];

/** The statement of a cell in a logic, as deduxit's JSON. */
function statementOf(doc: Doc, logic: string): string {
  return deduxit.workspace_statement("ordinary", doc.body, logic, SETTINGS);
}

function check(doc: Doc, fragment: string): Failure | undefined {
  const result = attempt(() => statementOf(doc, fragment));
  return result instanceof Failure ? result : undefined;
}

interface Sequent {
  formulas: unknown[];
  atoms: unknown[];
  left: number[];
  right: number[];
  [key: string]: unknown;
}

/** The text of one formula of a sequent's forest. */
function formulaTexts(sequent: Sequent, logic: string): (id: number) => string {
  const cache = new Map<number, string>();
  return (id) => {
    let known = cache.get(id);
    if (known === undefined) {
      const read = attempt(() =>
        call<{ text: string }>(() =>
          deduxit.ordinary_read(
            JSON.stringify({ ...sequent, left: [], right: [id], version: sequent["version"] ?? 8 }),
            logic,
            SETTINGS,
          ),
        ),
      );
      known = read instanceof Failure ? `#${id}` : read.text.replace(/^⊢ ?/, "");
      cache.set(id, known);
    }
    return known;
  };
}

/** The verdict as a line. */
export function verdictLine(outcome: Outcome, what: string): string {
  switch (outcome.verdict) {
    case "valid":
    case "proved":
      return `valid in ${what}`;
    case "not_valid":
    case "unprovable":
      return `not valid in ${what}`;
    default: {
      const reason = outcome.reason;
      const limit = reason?.kind.replaceAll("_", " ") ?? "a bound";
      return `unknown in ${what}: the ${limit}${reason?.limit === undefined ? "" : ` of ${reason.limit}`} was reached`;
    }
  }
}

const logicName = (logic: string) => `${logic} logic`;

const goalOf = (view: View, goal: number) =>
  (view["goals"] as { goal: number; left: string[]; right: string[] }[]).find(
    (x) => x.goal === goal,
  );

const adapter: Adapter = {
  ...byDeduxit("ordinary"),
  drawing: (session) => deduxit.ordinary_draw(session, SETTINGS),
  choices: (session, view, goal): Choices => {
    const g = goalOf(view, goal);
    if (!g) return { buttons: [], refused: [] };
    const structural = new Set(["WL", "WR", "CL", "CR"]);
    const found: Button[] = [];
    const rest: Button[] = [];
    const refused: string[] = [];
    for (const side of ["left", "right"] as const) {
      const formulas = side === "left" ? g.left : g.right;
      formulas.forEach((formula, position) => {
        const candidates = attempt(() =>
          call<Candidate[]>(() =>
            deduxit.candidates(
              "ordinary",
              session,
              goal,
              JSON.stringify({ side, position }),
              SETTINGS,
            ),
          ),
        );
        if (candidates instanceof Failure) return;
        for (const c of candidates) {
          const title = `${c.rule} on ${formula}${c.rule === "ax" ? ` (${side})` : ""}`;
          if (c.status === "refused") {
            refused.push(`${title}: ${c.refusal?.message ?? "refused"}`);
            continue;
          }
          (structural.has(c.rule) ? rest : found).push({
            title,
            step: { side, position, rule: c.rule },
          });
        }
      });
    }
    return { buttons: [...found, ...rest], refused };
  },
  title: (view, goal, step) => {
    const { side, position, rule, witness } = step as {
      side: "left" | "right";
      position: number;
      rule: string;
      witness?: string;
    };
    const formula = goalOf(view, goal)?.[side][position] ?? `formula ${position}`;
    return `${rule} on ${formula}${witness === undefined ? "" : `, with ${witness}`}`;
  },
};

/** Starts a search for the cell's sequent and runs it; Run's outputs share the last one. */
const decide = remembered(
  (doc: Doc, logic: string) => `${logic}\n${doc.body}`,
  (doc: Doc, logic: string) => {
    const statement = statementOf(doc, logic);
    const started = call<Started<View>>(() =>
      deduxit.start("ordinary", statement, logic, SETTINGS),
    );
    const closed = call<Started<View>>(() =>
      deduxit.close("ordinary", JSON.stringify(started.session), 0, SETTINGS),
    );
    return {
      statement,
      session: JSON.stringify(closed.session),
      view: closed.view,
      outcome: closed.outcome as Outcome,
    };
  },
);

function proofTree(session: string): Tree | undefined {
  const drawn = attempt(() => deduxit.ordinary_draw(session, SETTINGS));
  if (drawn instanceof Failure) return undefined;
  return treeOf(inferencesOf(descriptionOf(drawn)));
}

/** Run's verdict: one line (D56). */
async function run({ doc, fragment }: Context): Promise<Produced> {
  const found = attempt(() => decide(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: failureItems(found, doc) };
  return { status: "ok", items: [text(verdictLine(found.outcome, logicName(fragment)))] };
}

/** Run's proof: the derivation found, as a tree. */
async function proof({ doc, fragment }: Context): Promise<Produced> {
  const found = attempt(() => decide(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: diagnosticsOf(found, doc) };
  const { outcome, session, view } = found;
  if (outcome.verdict !== "valid")
    return {
      status: "ok",
      items: [text(`no proof: ${verdictLine(outcome, logicName(fragment))}`)],
    };
  const drawn = view.inferences.length > 0 ? proofTree(session) : undefined;
  return {
    status: "ok",
    items: [
      drawn
        ? tree(drawn)
        : text("the proof is a clausal one from the SAT solver, which has no drawing"),
    ],
  };
}

/** Run's countermodel: a Kripke model or a finite structure that refutes the sequent. */
async function countermodel({ doc, fragment }: Context): Promise<Produced> {
  const found = attempt(() => decide(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: diagnosticsOf(found, doc) };
  const { outcome } = found;
  if (outcome.verdict !== "not_valid")
    return {
      status: "ok",
      items: [text(`no countermodel: ${verdictLine(outcome, logicName(fragment))}`)],
    };
  const items: Item[] = [];
  if (outcome.countermodel) {
    const drawing = attempt(() =>
      deduxit.ordinary_model_drawing(JSON.stringify(outcome), SETTINGS),
    );
    const description = drawing instanceof Failure ? "" : descriptionOf(drawing);
    items.push(...kripkeItems(outcome.countermodel.model, description));
  } else if (outcome.structure) {
    items.push(
      text(`a finite structure of ${outcome.structure.structure.size} elements refutes it`),
      ...structureItems(outcome.structure.structure),
    );
  } else items.push(text("deduxit found no countermodel to show"));
  return { status: "ok", items };
}

async function steps({ doc, fragment }: Context): Promise<Produced> {
  const statement = attempt(() => statementOf(doc, fragment));
  if (statement instanceof Failure) return { status: "error", items: failureItems(statement, doc) };
  const started = attempt(() => startSession(adapter, statement, fragment));
  if (started instanceof Failure) return { status: "error", items: failureItems(started, doc) };
  return { status: "ok", items: started.items };
}

/** What a classical method says in a cell of another logic: Run's verdict there may differ. */
const classically = (method: string, fragment: string): Item[] =>
  fragment === "classical"
    ? []
    : [
        text(
          `This ${method} judges in classical logic. Run judges in ${logicName(fragment)}, where fewer sequents are valid.`,
        ),
      ];

function truthTable({ doc, fragment }: Context): Produced {
  const statement = attempt(() => statementOf(doc, "classical"));
  if (statement instanceof Failure) return { status: "error", items: failureItems(statement, doc) };
  const outcome = attempt(() =>
    call<{
      verdict: string;
      search: { table: { sequent: Sequent; rows: string[]; falsifying: number[] } };
    }>(() => deduxit.ordinary_table(statement, SETTINGS)),
  );
  if (outcome instanceof Failure)
    return { status: "error", items: [text(`error: ${outcome.message}`)] };
  const { sequent, rows, falsifying } = outcome.search.table;
  const name = formulaTexts(sequent, "classical");
  const columns = sequent.formulas.map((_, i) => name(i));
  return {
    status: "ok",
    items: [
      ...classically("truth table", fragment),
      text(`${rows.length} rows, ${falsifying.length} falsifying`),
      table(
        [...columns, "sequent"],
        rows.map((row, i) => [
          ...[...row].map((c) => c),
          falsifying.includes(i) ? "fails" : "holds",
        ]),
      ),
    ],
  };
}

interface TableauNode {
  lines: [string, number][];
  expands?: [number, string];
  children?: number[];
  end?: { kind: string };
}

function tableau({ doc, fragment }: Context): Produced {
  const statement = attempt(() => statementOf(doc, "classical"));
  if (statement instanceof Failure) return { status: "error", items: failureItems(statement, doc) };
  const outcome = attempt(() =>
    call<{
      verdict: string;
      search: { tableau: { sequent: Sequent; nodes: TableauNode[] } };
    }>(() => deduxit.ordinary_tableau(statement, SETTINGS)),
  );
  if (outcome instanceof Failure)
    return { status: "error", items: [text(`error: ${outcome.message}`)] };
  const { sequent, nodes } = outcome.search.tableau;
  const name = formulaTexts(sequent, "classical");
  const build = (n: number, seen: Set<number>): Tree => {
    const node = nodes[n] as TableauNode;
    const lines = node.lines.map(([sign, id]) => `${sign} ${name(id)}`).join(",  ");
    const rule = node.expands ? `    ${node.expands[1]}` : "";
    const end = node.end ? `    ${node.end.kind}` : "";
    const children = (node.children ?? [])
      .filter((c) => !seen.has(c) && nodes[c] !== undefined)
      .map((c) => build(c, new Set([...seen, n])));
    return {
      label: `${lines}${rule}${end}`,
      kind: node.end ? (node.end.kind === "closed" ? "leaf" : "open") : "rule",
      ...(children.length > 0 ? { children } : {}),
    };
  };
  return {
    status: "ok",
    items: [
      ...classically("tableau", fragment),
      text(`${outcome.verdict === "valid" ? "closed" : "open"} tableau`),
      tree(build(0, new Set())),
    ],
  };
}

function drawing({ doc, fragment }: Context): Produced {
  const found = attempt(() => decide(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: failureItems(found, doc) };
  const { outcome, session } = found;
  if (outcome.verdict === "valid") {
    const drawn = attempt(() => callText(() => deduxit.ordinary_draw(session, SETTINGS)));
    if (!(drawn instanceof Failure)) return { status: "ok", items: [svg(drawn)] };
  }
  if (outcome.verdict === "not_valid") {
    const drawn = attempt(() =>
      callText(() => deduxit.ordinary_model_drawing(JSON.stringify(outcome), SETTINGS)),
    );
    if (!(drawn instanceof Failure)) return { status: "ok", items: [svg(drawn)] };
  }
  return {
    status: "ok",
    items: [text("nothing to draw: the sequent has no derivation or Kripke model")],
  };
}

function exports({ doc, fragment }: Context): Produced {
  const found = attempt(() => decide(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: failureItems(found, doc) };
  if (found.outcome.verdict !== "valid")
    return {
      status: "ok",
      items: [
        text(verdictLine(found.outcome, logicName(fragment))),
        text("there is no proof to export"),
      ],
    };
  return {
    status: "ok",
    items: exported(["text", "latex", "typst", "rocq"], (format) =>
      deduxit.ordinary_export(found.session, format, SETTINGS),
    ),
  };
}

export const ordinary: Suite = {
  vocabulary,
  holds: "one sequent",
  tokens: () => tokens,
  check,
  produce: {
    run,
    proof,
    countermodel,
    steps,
    table: truthTable,
    tableau,
    drawing,
    export: exports,
  },
  action: ({ action, args }) => act(action, args),
  release: releaseSessions,
  reset: resetSessions,
};
