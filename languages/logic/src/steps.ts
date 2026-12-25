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
 * deduxit says applies (`candidates`), and one that lists the rules that do
 * not apply with deduxit's reason for each. Where deduxit has a search, one
 * more closes the goal by it, and one gives a hint (the step the search takes
 * first, `hint`). The hint and the reasons are shown on demand, since a hint
 * runs a search. The derivation's item has Undo.
 */
import type { Item } from "@paidia/protocol";
import { type Inference, inferencesOf, treeOf } from "./derivation.ts";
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
  /** What else is in force at a goal, beside its sequent: a line each. */
  inForce(view: View, goal: number): string[];
  /** The steps that apply to a goal, and the rules that do not. */
  choices(session: string, view: View, goal: number): Choices;
  /** A step's title, for a step that deduxit's hint gives. */
  title(view: View, goal: number, step: unknown): string;
  /** Whether deduxit has a search for these goals: without one there is no hint. */
  searches(view: View): boolean;
  /** Takes a step on a goal. This and the two after it answer as deduxit does, in JSON. */
  apply(session: string, goal: number, step: unknown): string;
  close(session: string, view: View, goal: number): string;
  hint(session: string, view: View, goal: number): string;
}

/** The part of an adapter in which deduxit's own calls are enough. */
export const byDeduxit = (
  suite: Adapter["suite"],
): Pick<Adapter, "suite" | "inForce" | "searches" | "apply" | "close" | "hint"> => ({
  suite,
  inForce: () => [],
  searches: () => true,
  apply: (session, goal, step) =>
    deduxit.apply(suite, session, goal, JSON.stringify(step), SETTINGS),
  close: (session, _, goal) => deduxit.close(suite, session, goal, SETTINGS),
  hint: (session, _, goal) => deduxit.hint(suite, session, goal, SETTINGS),
});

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
  /** Why the search did not close the goal, once it was asked to. */
  open?: string;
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

/** The longest title that a button may have; a longer one is cut. */
const LONGEST = 100;
const titled = (title: string) =>
  title.length > LONGEST ? `${title.slice(0, LONGEST - 1)}…` : title;

const goalId = (n: number) => `goal-${n}`;

function treeItem(ref: string, state: Kept, inferences: Inference[]): Item {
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

/** A goal's item: its sequent as the tree writes it, what was asked for, and its buttons. */
function goalItem(ref: string, state: Kept, goal: number, sequent: string): Item {
  const { adapter, session, view } = state;
  const { buttons, refused } = adapter.choices(session, view, goal);
  const note = state.notes.get(goal) ?? {};
  const lines = [`goal ${goal}: ${sequent}`, ...adapter.inForce(view, goal)];
  if (note.hint) lines.push(...note.hint);
  if (note.open) lines.push(note.open);
  if (note.why)
    lines.push(
      refused.length > 0 ? "rules that do not apply:" : "every rule on this goal applies",
      ...refused.map((r) => `  ${r}`),
    );
  const searches = adapter.searches(view);
  const fixed = [
    ...(searches && !note.open
      ? [{ id: "close", title: "Close this goal by search", args: { ref, goal } }]
      : []),
    ...(note.hinted
      ? [
          {
            id: "apply",
            title: titled(`Take the hint: ${note.hinted.title}`),
            args: { ref, goal, step: note.hinted.step },
          },
        ]
      : note.hint || !searches
        ? []
        : [{ id: "hint", title: "Hint", args: { ref, goal } }]),
    ...(note.why || refused.length === 0
      ? []
      : [{ id: "why", title: "Why not the other rules?", args: { ref, goal } }]),
  ];
  const room = MOST - fixed.length;
  if (buttons.length > room)
    lines.push(`${buttons.length - room} more steps apply that have no button here`);
  return {
    kind: KIND.text,
    data: lines.join("\n"),
    id: goalId(goal),
    op: "replace",
    actions: [
      ...fixed,
      ...buttons.slice(0, room).map((b) => ({
        id: "apply",
        title: titled(b.title),
        args: { ref, goal, step: b.step },
      })),
    ],
  };
}

/** The items for a session's current state, clearing the goals that closed. */
function itemsOf(ref: string, state: Kept): Item[] {
  const inferences = inferencesOf(
    descriptionOf(callText(() => state.adapter.drawing(state.session))),
  );
  const sequents = new Map(
    inferences.filter((i) => i.open).map((i) => [state.view.inferences[i.number - 1], i.text]),
  );
  const items: Item[] = [treeItem(ref, state, inferences)];
  const open = new Set(state.view.goals.map((g) => g.goal));
  for (const goal of state.shown)
    if (!open.has(goal)) items.push({ kind: KIND.text, data: "", id: goalId(goal), op: "clear" });
  for (const goal of state.notes.keys()) if (!open.has(goal)) state.notes.delete(goal);
  for (const { goal } of state.view.goals)
    items.push(goalItem(ref, state, goal, sequents.get(goal) ?? ""));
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

/** Why the search has no proof of a goal; nothing where it found one. */
function noProof({ verdict, reason }: Outcome): string | undefined {
  if (verdict === "not_valid" || verdict === "unprovable") return "this goal cannot be proved";
  if (verdict === "unknown")
    return `the search stopped at its ${reason?.kind.replaceAll("_", " ") ?? "bound"}`;
  return undefined;
}

/** The lines and the step of deduxit's hint for a goal. */
function hintOf(state: Kept, goal: number): Note {
  const hinted = attempt(() =>
    call<{ outcome: Outcome; steps: unknown[] }>(() =>
      state.adapter.hint(state.session, state.view, goal),
    ),
  );
  if (hinted instanceof Failure) return { hint: [`no hint: ${hinted.message}`] };
  const { outcome, steps } = hinted;
  const first = steps[0];
  if (proved(outcome) && first !== undefined) {
    const title = state.adapter.title(state.view, goal, first);
    return { hint: [`hint: ${title}`], hinted: { title, step: first } };
  }
  const none = noProof(outcome);
  if (none) return { hint: [`no hint: ${none}`] };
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
    else if (action === "undo") next(deduxit.undo(adapter.suite, state.session, SETTINGS));
    else if (action === "close" && args.goal !== undefined) {
      const { goal } = args;
      const answer = adapter.close(state.session, state.view, goal);
      const { view, outcome } = call<Started<View>>(() => answer);
      if (view.steps > state.view.steps) next(answer);
      else {
        const none = outcome && noProof(outcome);
        note(goal, { open: `not closed: ${none ?? "the proof found cannot be shown in steps"}` });
      }
    } else if (action === "apply" && args.goal !== undefined)
      next(adapter.apply(state.session, args.goal, args.step));
    else throw new Failure("action", "invalid", `unknown action ${action}`, {});
    return itemsOf(args.ref, state);
  });
  if (result instanceof Failure)
    return { status: "error", items: [text(`error: ${result.message}`, "status")] };
  return { status: "ok", items: result };
}
