/**
 * λ-terms, from deduxit's lambda suite: the untyped, simply typed and System F
 * calculi, each also in a linear and an affine form. A cell is a term, `\x:a.
 * \y:b. x`, with its free variables declared as in `f : a -> b |- f`, or a
 * type, `a -> b -> a`, whose terms are looked for (the framework's docs/plan.md D37).
 *
 *   run       a term: its type, its normal form, and for an untyped term its
 *             principal type; a type: a term of it, or why there is none, and
 *             the terms it has
 *   steps     the reduction of a term, one β step at a time
 *   derivation the typing derivation of a term as a tree
 *   drawing   the typing derivation as SVG
 *   export    the typing derivation as LaTeX and Typst
 *   countermodel  for a type without terms, the Kripke model that shows it
 */
import type { Item } from "@paidia/protocol";
import type { Doc } from "./document.ts";
import { inferencesOf, treeOf } from "./derivation.ts";
import { lambda as vocabulary } from "./fragments.ts";
import {
  code,
  diagnosticsOf,
  exported,
  failureItems,
  kripkeItems,
  svg,
  text,
  tree,
} from "./items.ts";
import { remembered } from "./remembered.ts";
import type { Context, Produced, Suite, TokenDoc } from "./suite.ts";
import {
  attempt,
  call,
  callText,
  deduxit,
  descriptionOf,
  Failure,
  type Kripke,
  SETTINGS,
} from "./wasm.ts";

const tokens: TokenDoc[] = [
  {
    symbols: ["\\", "λ"],
    title: "abstraction",
    meaning:
      "`\\x:a. M`: the function of x, of type a, with result M. The annotation is left out in the untyped calculus.",
  },
  {
    symbols: ["/\\", "Λ"],
    followed: /^\s*[\p{L}_][\p{L}\p{N}_']*\s*\./u,
    title: "type abstraction",
    meaning: "`/\\X. M` (System F): M for every type X. Applied as `f [a]`.",
  },
  {
    symbols: ["->", "→"],
    title: "function type",
    meaning: "`a -> b`: functions from a to b. Groups to the right.",
  },
  {
    symbols: ["*", "∧", "/\\"],
    title: "product type",
    meaning: "`a * b`: pairs, `<M, N>`, taken apart by `fst` and `snd`.",
  },
  {
    symbols: ["\\/", "∨"],
    title: "sum type",
    meaning: "`a \\/ b`: `inl(M)` or `inr(M)`, taken apart by `case`.",
  },
  {
    symbols: ["false", "⊥"],
    title: "empty type",
    meaning: "`false`: no term; `abort(M)` from a term of it.",
  },
  {
    symbols: ["forall", "∀"],
    title: "polymorphic type",
    meaning: "`forall X. A` (System F): A for every type X.",
  },
  {
    symbols: [":"],
    title: "type annotation",
    meaning: "`x : a`: the variable x has type a, in a binder or in the context before `|-`.",
  },
  {
    symbols: ["|-", "⊢"],
    title: "turnstile",
    meaning:
      "`x : a, f : a -> b |- f x`: the term on the right, with its free variables declared on the left.",
  },
  {
    symbols: ["fst", "snd"],
    title: "projection",
    meaning: "`fst(M)`, `snd(M)`: the components of a pair.",
  },
  {
    symbols: ["case"],
    title: "case",
    meaning: "`case M of inl(x) -> N | inr(y) -> P`: take a sum apart.",
  },
];

type Task = { kind: "term"; term: string } | { kind: "type"; type: string };

/** Reads the cell as a term or, failing that, as a type. */
function read(doc: Doc, calculus: string): Task {
  const body = doc.body;
  const term = attempt(() => deduxit.lambda_read(body, calculus, SETTINGS));
  if (!(term instanceof Failure)) return { kind: "term", term };
  if (/[\\λΛ]|\/\\/.test(body) || calculus.startsWith("untyped")) throw term;
  const type = attempt(() => deduxit.lambda_read_type(body, SETTINGS));
  if (!(type instanceof Failure)) return { kind: "type", type };
  throw /:/.test(body) ? term : type;
}

function check(doc: Doc, calculus: string): Failure | undefined {
  const result = attempt(() => read(doc, calculus));
  return result instanceof Failure ? result : undefined;
}

interface TermDoc {
  text?: string;
  judgement?: string;
  [key: string]: unknown;
}

interface Reduced {
  end: string;
  steps: unknown[];
  term: TermDoc;
  next: unknown;
}

const reduce = (term: string, steps?: number) =>
  call<Reduced>(() =>
    deduxit.lambda_reduce(term, steps === undefined ? "" : JSON.stringify({ steps }), SETTINGS),
  );

/** The typing of a term, checked: a term of an untyped calculus is typed at its principal type first. */
function typingOf(term: string, calculus: string): string {
  const typed = calculus.startsWith("untyped")
    ? callText(() => deduxit.lambda_infer(term, SETTINGS))
    : term;
  return callText(() => deduxit.lambda_check(typed, SETTINGS));
}

/** The search for a term of a type; Run's outputs share the last one. */
const inhabit = remembered(
  (type: string) => type,
  (type: string) =>
    call<{ verdict: string; term?: TermDoc; countermodel?: { model: Kripke } }>(() =>
      deduxit.lambda_inhabit(type, SETTINGS),
    ),
);

/** What a cell's task is, as the typing derivation and the checked term. */
function derivationOf(doc: Doc, calculus: string): { typing: string } | { message: string } {
  const task = read(doc, calculus);
  if (task.kind === "term") {
    const typing = attempt(() => typingOf(task.term, calculus));
    return typing instanceof Failure ? { message: typing.message } : { typing };
  }
  const found = inhabit(task.type);
  if (found.verdict !== "inhabited" || !found.term)
    return { message: "the type has no term to draw" };
  return { typing: callText(() => deduxit.lambda_check(JSON.stringify(found.term), SETTINGS)) };
}

/** How many terms a type has. */
type Count = { kind: "exactly" | "at_least"; count: number } | { kind: "infinite" };

function counted(found: Count): string {
  if (found.kind === "infinite") return "infinitely many terms up to βη-equality, among them";
  const { count, kind } = found;
  return `${kind === "exactly" ? "" : "at least "}${count} term${count === 1 ? "" : "s"} up to βη-equality`;
}

/** The most steps that the reduction shows. */
const MOST_STEPS = 200;

async function run({ doc, fragment }: Context): Promise<Produced> {
  const task = attempt(() => read(doc, fragment));
  if (task instanceof Failure) return { status: "error", items: failureItems(task, doc) };
  const items: Item[] = [];
  if (task.kind === "term") {
    const typed = attempt(() => call<TermDoc>(() => deduxit.lambda_check(task.term, SETTINGS)));
    const untyped = fragment.startsWith("untyped");
    if (!untyped) {
      if (typed instanceof Failure) return { status: "error", items: failureItems(typed, doc) };
      items.push(text(typed.judgement ?? ""));
    }
    const reduced = attempt(() => reduce(task.term));
    if (reduced instanceof Failure) return { status: "error", items: failureItems(reduced, doc) };
    const n = reduced.steps.length;
    items.push(
      reduced.end === "normal_form"
        ? text(`normal form: ${reduced.term.text ?? ""}  (${n} ${n === 1 ? "step" : "steps"})`)
        : text(
            `reduction stopped after ${n} steps (${reduced.end.replaceAll("_", " ")}): ${reduced.term.text ?? ""}`,
          ),
    );
    if (untyped) {
      const inferred = attempt(() =>
        call<TermDoc>(() => deduxit.lambda_infer(task.term, SETTINGS)),
      );
      items.push(
        text(
          inferred instanceof Failure
            ? `no simple type: ${inferred.message.replace(/^the term is not well typed: /, "")}`
            : `principal type: ${inferred.judgement ?? ""}`,
        ),
      );
    }
    return { status: "ok", items };
  }
  const found = attempt(() => inhabit(task.type));
  if (found instanceof Failure) return { status: "error", items: failureItems(found, doc) };
  if (found.verdict === "inhabited") {
    items.push(text(`inhabited: ${found.term?.judgement ?? ""}`));
    const listed = attempt(() =>
      call<{ count: Count; terms: TermDoc[] }>(() =>
        deduxit.lambda_enumerate(task.type, "", SETTINGS),
      ),
    );
    if (!(listed instanceof Failure)) {
      const terms = listed.terms.map((t) => t.text ?? "").join(",  ");
      items.push(text(`${counted(listed.count)}: ${terms}`));
    }
  } else if (found.verdict === "empty") {
    items.push(text("empty: no term has this type"));
  } else items.push(text(`undecided: ${found.verdict.replaceAll("_", " ")}`));
  return { status: "ok", items };
}

async function steps({ doc, fragment, emit }: Context): Promise<Produced> {
  const task = attempt(() => read(doc, fragment));
  if (task instanceof Failure) return { status: "error", items: failureItems(task, doc) };
  if (task.kind === "type")
    return { status: "ok", items: [text("a type has no reduction: write a term")] };
  let current = task.term;
  emit([code(((JSON.parse(current) as TermDoc).text ?? "").trim(), "text")]);
  for (let i = 0; ; i++) {
    const step = attempt(() => reduce(current, 1));
    if (step instanceof Failure)
      return { status: "error", items: [text(`error: ${step.message}`)] };
    if (step.steps.length === 0) break;
    if (i === MOST_STEPS) {
      emit([text(`stopped after ${MOST_STEPS} steps: the term reduces further`)]);
      break;
    }
    emit([code(`→ ${step.term.text ?? ""}`, "text")]);
    current = JSON.stringify(step.term);
    if (step.end === "normal_form") break;
  }
  return "ok";
}

function derivation({ doc, fragment }: Context): Produced {
  const found = attempt(() => derivationOf(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: failureItems(found, doc) };
  if ("message" in found) return { status: "ok", items: [text(found.message)] };
  const drawn = callText(() => deduxit.lambda_draw(found.typing, SETTINGS));
  const root = treeOf(inferencesOf(descriptionOf(drawn)));
  return { status: "ok", items: root ? [tree(root)] : [text("no derivation")] };
}

function drawing({ doc, fragment }: Context): Produced {
  const found = attempt(() => derivationOf(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: failureItems(found, doc) };
  if ("message" in found) return { status: "ok", items: [text(found.message)] };
  return {
    status: "ok",
    items: [svg(callText(() => deduxit.lambda_draw(found.typing, SETTINGS)))],
  };
}

function exports({ doc, fragment }: Context): Produced {
  const found = attempt(() => derivationOf(doc, fragment));
  if (found instanceof Failure) return { status: "error", items: failureItems(found, doc) };
  if ("message" in found) return { status: "ok", items: [text(found.message)] };
  return {
    status: "ok",
    items: exported(["latex", "typst"], (format) =>
      deduxit.lambda_export(found.typing, format, SETTINGS),
    ),
  };
}

/** Run's countermodel: for a type without terms, the Kripke model that shows it (D56). */
async function countermodel({ doc, fragment }: Context): Promise<Produced> {
  const task = attempt(() => read(doc, fragment));
  if (task instanceof Failure) return { status: "error", items: diagnosticsOf(task, doc) };
  if (task.kind === "term")
    return {
      status: "ok",
      items: [text("no countermodel: a countermodel is for a type without terms")],
    };
  const found = attempt(() => inhabit(task.type));
  if (found instanceof Failure) return { status: "error", items: diagnosticsOf(found, doc) };
  if (found.verdict !== "empty" || !found.countermodel)
    return {
      status: "ok",
      items: [
        text(
          found.verdict === "inhabited"
            ? "no countermodel: the type has a term"
            : `no countermodel: ${found.verdict.replaceAll("_", " ")}`,
        ),
      ],
    };
  const { model } = found.countermodel;
  const meaning = `An arrow points from a world to a world above it, which forces everything the world below forces.
World ${model.world} does not force the type, so no term has it.`;
  return { status: "ok", items: kripkeItems(model, meaning) };
}

export const lambda: Suite = {
  vocabulary,
  holds: "one term or type",
  tokens: () => tokens,
  check,
  produce: { run, countermodel, steps, derivation, drawing, export: exports },
};
