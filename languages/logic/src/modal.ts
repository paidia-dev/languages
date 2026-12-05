/**
 * Modal logic, the systems from K to S5. A cell is one sequent with `[]` (□)
 * and `<>` (◇) added to ordinary logic (the framework's docs/plan.md D37).
 *
 *   run       the verdict, then the derivation in the system's labelled
 *             calculus as a tree, or the Kripke countermodel as a graph and a
 *             table
 *   drawing   the derivation, or the model, as SVG
 *   export    the derivation as LaTeX and Typst
 *
 * deduxit's modal suite has no step-by-step session, so there is no `steps`.
 */
import type { Item } from "@code-playgrounds/protocol";
import type { Doc } from "./document.ts";
import { inferencesOf, treeOf } from "./derivation.ts";
import { modalLogic as vocabulary } from "./fragments.ts";
import { code, diagnosticsOf, failureItems, kripkeItems, svg, text, tree } from "./items.ts";
import { remembered } from "./remembered.ts";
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
} from "./wasm.ts";

const tokens: TokenDoc[] = [
  {
    symbols: ["[]", "□"],
    title: "necessarily",
    meaning: "`[]A`: A holds at every world this world sees. Binds as tightly as `~`.",
  },
  {
    symbols: ["<>", "◇"],
    title: "possibly",
    meaning: "`<>A`: A holds at some world this world sees.",
  },
  { symbols: ["->", "→"], title: "implication", meaning: "`A -> B`: if A then B." },
  { symbols: ["/\\", "∧"], title: "conjunction", meaning: "`A /\\ B`: both." },
  { symbols: ["\\/", "∨"], title: "disjunction", meaning: "`A \\/ B`: one of them at least." },
  { symbols: ["~", "¬"], title: "negation", meaning: "`~A`: A does not hold." },
  { symbols: ["<->", "↔"], title: "equivalence", meaning: "`A <-> B`: each implies the other." },
  { symbols: ["true", "⊤"], title: "truth", meaning: "`true`." },
  { symbols: ["false", "⊥"], title: "falsity", meaning: "`false`." },
  {
    symbols: ["|-", "⊢"],
    title: "turnstile",
    meaning:
      "`A, B |- C`: C holds at every world where A and B hold, in every model of the system.",
  },
];

const statementOf = (doc: Doc, system: string) =>
  deduxit.workspace_statement("modal", doc.body, system, SETTINGS);

function check(doc: Doc, system: string): Failure | undefined {
  const result = attempt(() => statementOf(doc, system));
  return result instanceof Failure ? result : undefined;
}

/** Decides the cell's sequent in a system; Run's outputs share the last answer. */
const decide = remembered(
  (doc: Doc, system: string) => `${system}\n${doc.body}`,
  (doc: Doc, system: string) =>
    call<Outcome & { derivation?: unknown }>(() =>
      deduxit.modal_decide(statementOf(doc, system), SETTINGS),
    ),
);

function verdictLine(outcome: Outcome, system: string): string {
  switch (outcome.verdict) {
    case "valid":
      return `valid in ${system}`;
    case "not_valid":
      return `not valid in ${system}`;
    default: {
      const reason = outcome.reason;
      return `unknown in ${system}: the ${reason?.kind.replaceAll("_", " ") ?? "bound"}${reason?.limit === undefined ? "" : ` of ${reason.limit}`} was reached`;
    }
  }
}

/** Run's verdict: one line (D56). */
async function run({ doc, fragment }: Context): Promise<Produced> {
  const outcome = attempt(() => decide(doc, fragment));
  if (outcome instanceof Failure) return { status: "error", items: failureItems(outcome, doc) };
  return { status: "ok", items: [text(verdictLine(outcome, fragment))] };
}

/** Run's proof: the derivation in the system's labelled calculus, as a tree. */
async function proof({ doc, fragment }: Context): Promise<Produced> {
  const outcome = attempt(() => decide(doc, fragment));
  if (outcome instanceof Failure) return { status: "error", items: diagnosticsOf(outcome, doc) };
  if (outcome.verdict !== "valid")
    return { status: "ok", items: [text(`no proof: ${verdictLine(outcome, fragment)}`)] };
  const drawn = attempt(() =>
    callText(() => deduxit.modal_draw(JSON.stringify(outcome), SETTINGS)),
  );
  const found = drawn instanceof Failure ? undefined : treeOf(inferencesOf(descriptionOf(drawn)));
  return { status: "ok", items: [found ? tree(found) : text("the derivation has no drawing")] };
}

/** Run's countermodel: a Kripke model of the system that refutes the sequent. */
async function countermodel({ doc, fragment }: Context): Promise<Produced> {
  const outcome = attempt(() => decide(doc, fragment));
  if (outcome instanceof Failure) return { status: "error", items: diagnosticsOf(outcome, doc) };
  if (outcome.verdict !== "not_valid" || !outcome.countermodel)
    return { status: "ok", items: [text(`no countermodel: ${verdictLine(outcome, fragment)}`)] };
  const items: Item[] = [];
  const drawn = attempt(() =>
    callText(() => deduxit.modal_draw(JSON.stringify(outcome), SETTINGS)),
  );
  if (!(drawn instanceof Failure)) items.push(text(descriptionOf(drawn)));
  items.push(...kripkeItems(outcome.countermodel.model));
  return { status: "ok", items };
}

function drawing({ doc, fragment }: Context): Produced {
  const outcome = attempt(() => decide(doc, fragment));
  if (outcome instanceof Failure) return { status: "error", items: failureItems(outcome, doc) };
  const drawn = attempt(() =>
    callText(() => deduxit.modal_draw(JSON.stringify(outcome), SETTINGS)),
  );
  if (drawn instanceof Failure)
    return { status: "ok", items: [text(verdictLine(outcome, fragment)), text("nothing to draw")] };
  return { status: "ok", items: [svg(drawn)] };
}

function exports({ doc, fragment }: Context): Produced {
  const outcome = attempt(() => decide(doc, fragment));
  if (outcome instanceof Failure) return { status: "error", items: failureItems(outcome, doc) };
  if (outcome.verdict !== "valid")
    return {
      status: "ok",
      items: [text(verdictLine(outcome, fragment)), text("there is no derivation to export")],
    };
  const items: Item[] = [];
  for (const format of ["latex", "typst"]) {
    const written = attempt(() =>
      callText(() => deduxit.modal_export(JSON.stringify(outcome), format, SETTINGS)),
    );
    if (!(written instanceof Failure)) items.push(code(written, "text", `export-${format}`));
  }
  return { status: "ok", items };
}

export const modal: Suite = {
  vocabulary,
  tokens,
  check,
  produce: { run, proof, countermodel, drawing, export: exports },
};
