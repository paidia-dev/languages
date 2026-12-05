/**
 * Proving step by step: a deduxit session behind items that carry its `ref`
 * and buttons (the framework's docs/protocol.md §5.3, `playground/action`).
 *
 * A session is a document the caller keeps: every call takes it and answers
 * the next. The server keeps it under the `ref` of the item that shows the
 * derivation, in memory; the buttons' `args` name the ref and the step. A
 * restart of the worker loses the sessions: a button then says so, and the
 * reader runs the output again.
 *
 * Each open goal is an item of its own, with one button per step that
 * deduxit says applies (`candidates`), one to close the goal by its search,
 * one for a hint (the step the search takes first, `hint`), and one that
 * lists the rules that do not apply with deduxit's reason for each. The hint
 * and the reasons are shown on demand, since a hint runs a search. The
 * derivation's item has Undo.
 */
import type { Item } from "@code-playgrounds/protocol";
import { inferencesOf, treeOf } from "./derivation.ts";
import { KIND, text } from "./items.ts";
import {
  type Started,
  attempt,
  call,
  callText,
  deduxit,
  descriptionOf,
  Failure,
  type Outcome,
  SETTINGS,
} from "./wasm.ts";

/** A step a button takes, with its title. */
export interface Button {
  title: string;
  step: unknown;
}

/** One rule of deduxit's `candidates`: whether a step of it is legal on the goal now. */
export interface Candidate {
  rule: string;
  status: "applies" | "needs_input" | "refused";
  /** What the step takes (`witness`, `split`, a rule file's metavariables). */
  needs?: unknown;
  /** The members a rule file's rule acts on. */
  at?: number[];
  /** Why the step is refused: the error `apply` would throw. */
  refusal?: { message: string };
}

/** The steps of a goal: those offered, and why each other rule is not. */
export interface Choices {
  buttons: Button[];
  /** One line per rule that does not apply, or is not offered: `∧L on a ∨ b: <reason>`. */
  refused: string[];
}

/** What the suites differ in. */
export interface Adapter {
  suite: "ordinary" | "linear" | "rules";
  /** The suite's own drawing of the session as SVG. */
  drawing(session: string): string;
  /** An open goal's text. */
  goalText(view: View, goal: number): string;
  /** The steps that apply to a goal, and the rules that do not. */
  choices(session: string, view: View, goal: number): Choices;
  /** A step's title, for a step that deduxit's hint gives. */
  title(view: View, goal: number, step: unknown): string;
}

export interface View {
  finished: boolean;
  steps: number;
  goals: { goal: number }[];
  /** For each inference `i<n>` of the drawing, its goal. */
  inferences: number[];
  [key: string]: unknown;
}

/** What a goal shows on demand. */
interface Note {
  /** The hint's lines, once asked for. */
  hint?: string[];
  /** The step the hint takes, for its button. */
  hinted?: Button;
  /** Whether the rules that do not apply are listed. */
  why?: boolean;
}

interface Kept {
  adapter: Adapter;
  session: string;
  view: View;
  /** The goal items shown, so that a goal that closed is cleared. */
  shown: Set<number>;
  /** Each open goal's hint and reasons, once asked for. */
  notes: Map<number, Note>;
}

const kept = new Map<string, Kept>();
let counter = 0;

export function releaseSessions(refs: string[]): void {
  for (const ref of refs) kept.delete(ref);
}

export function resetSessions(): void {
  kept.clear();
}

/** The most buttons an item may have (`playground/action` allows 64). */
const MOST = 60;

const goalId = (n: number) => `goal-${n}`;

function treeItem(ref: string, state: Kept): Item {
  const inferences = inferencesOf(
    descriptionOf(callText(() => state.adapter.drawing(state.session))),
  );
  const goals = state.view.inferences;
  const root = treeOf(inferences, (i) => {
    const goal = goals[i.number - 1];
    if (i.open) return `${i.text}    ← goal ${goal}`;
    return i.rule ? `${i.text}    ${i.rule}` : i.text;
  });
  const actions =
    state.view.steps > 0 ? [{ id: "undo", title: "Undo the last step", args: { ref } }] : [];
  return {
    kind: KIND.tree,
    data: root ?? { label: "(no derivation)" },
    id: "derivation",
    op: "replace",
    ref,
    ...(actions.length > 0 ? { actions } : {}),
  };
}

/** A goal's item: its sequent, what was asked for, and its buttons. */
function goalItem(ref: string, state: Kept, goal: number): Item {
  const { buttons, refused } = state.adapter.choices(state.session, state.view, goal);
  const note = state.notes.get(goal) ?? {};
  const lines = [`goal ${goal}: ${state.adapter.goalText(state.view, goal)}`];
  if (note.hint) lines.push(...note.hint);
  if (note.why)
    lines.push(
      refused.length > 0 ? "rules that do not apply:" : "every rule on this goal applies",
      ...refused.map((r) => `  ${r}`),
    );
  const fixed = [
    { id: "close", title: "Close this goal by search", args: { ref, goal } },
    ...(note.hinted
      ? [
          {
            id: "apply",
            title: `Take the hint: ${note.hinted.title}`,
            args: { ref, goal, step: note.hinted.step },
          },
        ]
      : note.hint
        ? []
        : [{ id: "hint", title: "Hint", args: { ref, goal } }]),
    ...(note.why || refused.length === 0
      ? []
      : [{ id: "why", title: "Why not the other rules?", args: { ref, goal } }]),
  ];
  return {
    kind: KIND.text,
    data: lines.join("\n"),
    id: goalId(goal),
    op: "replace",
    actions: [
      ...fixed,
      ...buttons.slice(0, MOST - fixed.length).map((b) => ({
        id: "apply",
        title: b.title,
        args: { ref, goal, step: b.step },
      })),
    ],
  };
}

/** The items for a session's current state, clearing the goals that closed. */
function itemsOf(ref: string, state: Kept): Item[] {
  const items: Item[] = [treeItem(ref, state)];
  const open = new Set(state.view.goals.map((g) => g.goal));
  for (const goal of state.shown)
    if (!open.has(goal)) items.push({ kind: KIND.text, data: "", id: goalId(goal), op: "clear" });
  for (const goal of state.notes.keys()) if (!open.has(goal)) state.notes.delete(goal);
  for (const { goal } of state.view.goals) items.push(goalItem(ref, state, goal));
  state.shown = open;
  items.push(
    text(
      state.view.finished
        ? `finished in ${state.view.steps} step${state.view.steps === 1 ? "" : "s"}`
        : `${state.view.goals.length} open goal${state.view.goals.length === 1 ? "" : "s"}, ${state.view.steps} step${state.view.steps === 1 ? "" : "s"} taken`,
      "status",
    ),
  );
  return items;
}

/** Starts a session of a statement and shows it. */
export function startSession(
  adapter: Adapter,
  statement: string,
  parameter: string,
): { ref: string; items: Item[] } {
  const started = call<Started<View>>(() =>
    deduxit.start(adapter.suite, statement, parameter, SETTINGS),
  );
  const ref = `session-${++counter}`;
  const state: Kept = {
    adapter,
    session: JSON.stringify(started.session),
    view: started.view,
    shown: new Set(),
    notes: new Map(),
  };
  kept.set(ref, state);
  return { ref, items: itemsOf(ref, state) };
}

interface Args {
  ref: string;
  goal?: number;
  step?: unknown;
}

const argsOf = (value: unknown): Args | undefined => {
  if (typeof value !== "object" || value === null) return undefined;
  const { ref, goal, step } = value as Record<string, unknown>;
  if (typeof ref !== "string") return undefined;
  return {
    ref,
    ...(typeof goal === "number" ? { goal } : {}),
    ...(step === undefined ? {} : { step }),
  };
};

const proved = (o: Outcome) => o.verdict === "valid" || o.verdict === "proved";

/** The lines and the step of deduxit's hint for a goal. */
function hintOf(state: Kept, goal: number): Note {
  const hinted = attempt(() =>
    call<{ outcome: Outcome; steps: unknown[] }>(() =>
      deduxit.hint(state.adapter.suite, state.session, goal, SETTINGS),
    ),
  );
  if (hinted instanceof Failure) return { hint: [`no hint: ${hinted.message}`] };
  const { outcome, steps } = hinted;
  const first = steps[0];
  if (proved(outcome) && first !== undefined) {
    const title = state.adapter.title(state.view, goal, first);
    return { hint: [`hint: ${title}`], hinted: { title, step: first } };
  }
  if (outcome.verdict === "not_valid" || outcome.verdict === "unprovable")
    return { hint: ["hint: no step leads to a proof, since this goal cannot be proved"] };
  if (outcome.verdict === "unknown")
    return {
      hint: [
        `no hint: the search stopped at its ${outcome.reason?.kind.replaceAll("_", " ") ?? "bound"}`,
      ],
    };
  return { hint: ["no hint: the search found the proof but no first step"] };
}

/** A button: undo, a step, the search, a hint, or the reasons. */
export function act(action: string, value: unknown): { status: "ok" | "error"; items: Item[] } {
  const args = argsOf(value);
  const state = args ? kept.get(args.ref) : undefined;
  if (!args || !state)
    return {
      status: "error",
      items: [text("this session is gone: run the output again", "status")],
    };
  const { adapter } = state;
  const settings = SETTINGS;
  const result = attempt(() => {
    const next = (answer: string) => {
      const started = JSON.parse(answer) as Started<View>;
      state.session = JSON.stringify(started.session);
      state.view = started.view;
      // A step may number the goals anew: a hint or a list of reasons was for the goal before it.
      state.notes.clear();
    };
    const note = (goal: number, add: Note) =>
      state.notes.set(goal, { ...state.notes.get(goal), ...add });
    if (action === "hint" && args.goal !== undefined) note(args.goal, hintOf(state, args.goal));
    else if (action === "why" && args.goal !== undefined) note(args.goal, { why: true });
    else if (action === "undo") next(deduxit.undo(adapter.suite, state.session, settings));
    else if (action === "close" && args.goal !== undefined)
      next(deduxit.close(adapter.suite, state.session, args.goal, settings));
    else if (action === "apply" && args.goal !== undefined)
      next(
        deduxit.apply(adapter.suite, state.session, args.goal, JSON.stringify(args.step), settings),
      );
    else throw new Failure("action", "invalid", `unknown action ${action}`, {});
    return itemsOf(args.ref, state);
  });
  if (result instanceof Failure)
    return { status: "error", items: [text(`error: ${result.message}`, "status")] };
  return { status: "ok", items: result };
}
