/**
 * The Lean package's goals, from Lean's own answers: the interactive goals of an RPC call
 * (`Lean.Widget.getInteractiveGoals`, `getInteractiveTermGoal`) as the goals kind, each
 * subexpression a tag whose detail `playground/inspect` gives (the framework's D95); for a
 * host without the goals kind, `$/lean/plainGoal` and `$/lean/plainTermGoal` as text. Pure,
 * so that unit tests import it.
 */
import {
  type KnownKind,
  MAX_GOAL_NAME_LENGTH,
  MAX_GOALS,
  MAX_HYPOTHESES,
  MAX_HYPOTHESIS_NAME_LENGTH,
  MAX_HYPOTHESIS_NAMES,
  MAX_TAGS,
} from "@paidia/protocol";

/** Lean's tagged text (`CodeWithInfos`): text, a sequence, or a span with what it stands for. */
export type Code =
  | { text: string }
  | { append: Code[] }
  | { tag: [{ info: unknown; subexprPos?: string }, Code] };

interface Hypothesis {
  names: string[];
  type: Code;
  val?: Code;
}

interface InteractiveGoal {
  hyps: Hypothesis[];
  type: Code;
  /** The goal's tag, which `case` selects it by: a case of an induction, a name the proof gave. */
  userName?: string;
}

/** The answer to `getInteractiveGoals` (`null`: no tactic proof here). */
export type InteractiveGoals = { goals: InteractiveGoal[] } | null;
/** The answer to `getInteractiveTermGoal` (`null`: no term here). */
export type InteractiveTermGoal = (Omit<InteractiveGoal, "userName"> & { range?: unknown }) | null;

/** The goals kind (the framework's D95); the protocol's public names hold it only as a key of `KINDS`. */
export const GOALS_KIND = "application/vnd.playground.goals+json" satisfies KnownKind;

export interface Position {
  line: number;
  character: number;
}

export interface Item {
  id?: string;
  kind: string;
  data: unknown;
}

/** A span of a flattened text: UTF-16 offsets, the end exclusive, and Lean's reference. */
interface Span {
  from: number;
  to: number;
  info: unknown;
}

/** Tagged text as one string, with its spans in the order Lean nests them (outer first). */
export function flatten(code: unknown): { text: string; spans: Span[] } {
  let text = "";
  const spans: Span[] = [];
  const walk = (node: unknown): void => {
    if (typeof node !== "object" || node === null) return;
    if ("text" in node && typeof node.text === "string") text += node.text;
    else if ("append" in node && Array.isArray(node.append)) for (const c of node.append) walk(c);
    else if ("tag" in node && Array.isArray(node.tag)) {
      const [head, body] = node.tag as [unknown, unknown];
      const span: Span = { from: text.length, to: text.length, info: undefined };
      if (typeof head === "object" && head !== null && "info" in head) span.info = head.info;
      spans.push(span);
      walk(body);
      span.to = text.length;
    }
  };
  walk(code);
  return { text, spans: spans.filter((s) => s.to > s.from && s.info !== undefined) };
}

/** Where goals were asked, and which: `goals@<line>:<character>` or `expected@…` (the term's). */
export function goalsId(which: "goals" | "expected", position: Position): string {
  return `${which}@${position.line}:${position.character}`;
}

/** What an item's id says; undefined for an id this worker did not make. */
export function parseGoalsId(
  id: string,
): { which: "goals" | "expected"; position: Position } | undefined {
  const m = /^(goals|expected)@(\d+):(\d+)$/.exec(id);
  return m
    ? {
        which: m[1] as "goals" | "expected",
        position: { line: Number(m[2]), character: Number(m[3]) },
      }
    : undefined;
}

/** A goals item (and a line of what it left out), and Lean's reference for each of its tags, by the tag's id. */
export interface Built {
  items: Item[];
  refs: Map<string, unknown>;
}

const more = (n: number, one: string, many: string) => `${n} more ${n === 1 ? one : many}`;

/**
 * Goals as one item of the goals kind: each hypothesis and conclusion a text whose
 * subexpressions are tags, `<goal>.<n>` (numbered across the item, so the same answer gives
 * the same ids). Within the kind's limits whatever Lean prints: the goals past `MAX_GOALS`
 * and the hypotheses past `MAX_HYPOTHESES` are counted in a following line of text, names
 * past `MAX_HYPOTHESIS_NAMES` join the last one, and the tags past `MAX_TAGS` are left out (their text
 * stays). A goal with a name is headed as Lean prints it, `case succ`.
 */
export function goalsItem(id: string, goals: readonly InteractiveGoal[]): Built {
  const refs = new Map<string, unknown>();
  let count = 0;
  const tagged = (goal: number, code: unknown) => {
    const { text, spans } = flatten(code);
    const tags = [];
    for (const span of spans) {
      if (count >= MAX_TAGS) break;
      const tag = `${goal}.${count++}`;
      refs.set(tag, span.info);
      tags.push({ id: tag, from: span.from, to: span.to });
    }
    return tags.length > 0 ? { text, tags } : { text };
  };
  const left: string[] = [];
  const shown = goals.slice(0, MAX_GOALS);
  if (goals.length > shown.length) left.push(more(goals.length - shown.length, "goal", "goals"));
  const data = {
    goals: shown.map((g, i) => {
      if (g.hyps.length > MAX_HYPOTHESES)
        left.push(
          `goal ${i + 1}: ${more(g.hyps.length - MAX_HYPOTHESES, "hypothesis", "hypotheses")}`,
        );
      return {
        ...(g.userName ? { name: `case ${g.userName}`.slice(0, MAX_GOAL_NAME_LENGTH) } : {}),
        hypotheses: g.hyps.slice(0, MAX_HYPOTHESES).map((h) => {
          const names = h.names.slice(0, MAX_HYPOTHESIS_NAMES);
          const last = names.length - 1;
          if (h.names.length > MAX_HYPOTHESIS_NAMES) names[last] = h.names.slice(last).join(" ");
          // A local definition reads `x : Nat := 1` in Lean; the kind has its value with the name.
          if (h.val !== undefined && last >= 0)
            names[last] = `${names[last]} := ${flatten(h.val).text}`;
          return {
            names: names.map((n) => n.slice(0, MAX_HYPOTHESIS_NAME_LENGTH)),
            type: tagged(i, h.type),
          };
        }),
        conclusion: tagged(i, g.type),
      };
    }),
  };
  const items: Item[] = [{ id, kind: GOALS_KIND, data }];
  if (left.length > 0) items.push({ kind: "text/plain", data: `${left.join("\n")}\n` });
  return { items, refs };
}

/**
 * The goals at `position` as the goals kind: the tactic proof's goals, then the expected type
 * of the term there, each one item after a line that says which. Lean's own words where there
 * are none: "No goals" when the proof is done here, else that nothing is open.
 */
export function goalsItems(
  goals: InteractiveGoals,
  term: InteractiveTermGoal,
  position: Position,
): { items: Item[]; refs: Map<string, Map<string, unknown>> } {
  const items: Item[] = [];
  const refs = new Map<string, Map<string, unknown>>();
  const add = (id: string, of: readonly InteractiveGoal[]) => {
    const built = goalsItem(id, of);
    items.push(...built.items);
    refs.set(id, built.refs);
  };
  if (goals && goals.goals.length > 0) add(goalsId("goals", position), goals.goals);
  else if (goals) items.push({ kind: "text/plain", data: "No goals\n" });
  if (term) {
    items.push({ kind: "text/plain", data: "Expected type\n" });
    add(goalsId("expected", position), [term]);
  }
  if (items.length === 0) items.push({ kind: "text/plain", data: "No proof is open here.\n" });
  return { items, refs };
}

/**
 * Every reference into Lean's RPC session in one of its answers (an `RpcRef`, `{ p }`): what the
 * session keeps alive until it is released (`$/lean/rpc/release`), as Lean's infoview does.
 */
export function rpcRefs(value: unknown, into: unknown[] = []): unknown[] {
  if (Array.isArray(value)) for (const v of value) rpcRefs(v, into);
  else if (value !== null && typeof value === "object") {
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === "p" && typeof (value as { p: unknown }).p === "string")
      into.push(value);
    else for (const v of Object.values(value)) rpcRefs(v, into);
  }
  return into;
}

/** `$/lean/plainGoal`'s and `$/lean/plainTermGoal`'s answers as text, for a host without the goals kind. */
export function plainGoals(
  goals: { goals?: string[] } | null,
  term: { goal?: string } | null,
): Item[] {
  const parts: string[] = [];
  if (goals?.goals) parts.push(goals.goals.length > 0 ? goals.goals.join("\n\n") : "No goals");
  if (term?.goal) parts.push(`Expected type\n${term.goal}`);
  if (parts.length === 0) parts.push("No proof is open here.");
  return [{ kind: "text/plain", data: `${parts.join("\n\n")}\n` }];
}

/** A fenced block of Lean that holds `text` whatever its backticks. */
export function fenced(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}lean\n${text}\n${fence}`;
}

/** Contents are at most 64 KiB (the protocol's limit); Lean's are far shorter. */
const MOST_CONTENTS = 60_000;

/**
 * A tag's detail from `InteractiveDiagnostics.infoToInteractive`'s answer: the expression and
 * its type as Lean prints them, then the docstring of what it names.
 */
export function detail(
  info: {
    type?: unknown;
    exprExplicit?: unknown;
    doc?: string;
  } | null,
): string {
  if (!info) return "";
  const expr = info.exprExplicit === undefined ? "" : flatten(info.exprExplicit).text;
  const type = info.type === undefined ? "" : flatten(info.type).text;
  const head = expr && type ? `${expr} : ${type}` : expr || type;
  const parts = head ? [fenced(head)] : [];
  if (info.doc) parts.push(info.doc.trim());
  return parts.join("\n\n").slice(0, MOST_CONTENTS);
}
