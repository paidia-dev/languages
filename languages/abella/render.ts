/**
 * What the package shows, from what the prover says: the goals at a place, the messages of the
 * commands, and the problems. Pure, so that unit tests import it.
 */
import {
  GOALS_KIND,
  type Item,
  type KnownKind,
  MAX_GOAL_NAME_LENGTH,
  MAX_GOALS,
  MAX_HYPOTHESES,
  MAX_HYPOTHESIS_NAME_LENGTH,
  MAX_HYPOTHESIS_NAMES,
  MAX_TAG_ID_LENGTH,
  MAX_TAGS,
  type Position,
  type Range,
} from "@paidia/protocol";
import type { Goal, Proof, Said } from "./engine.ts";
import { boundIn, namesOf } from "./names.ts";

export const CODE_KIND = "application/vnd.playground.code+json" satisfies KnownKind;
export const TABLE_KIND = "application/vnd.playground.table+json" satisfies KnownKind;
export const DIAGNOSTICS_KIND = "application/vnd.playground.diagnostics+json" satisfies KnownKind;

/** The most messages of one command that are shown: a query may have any number of answers. */
export const MAX_MESSAGES = 1000;

export type Severity = 1 | 2 | 3 | 4;

export interface Problem {
  range: Range;
  severity: Severity;
  message: string;
  source: string;
}

/** Messages of the prover about its own work: what file it reads. */
const PROGRESS = /^(?:Reading specification|Importing|Loading)\b/;

const WARNING = /^Warning: /;

/** What a command said, apart: what it prints, and its warnings. An error is the outcome's. */
export function heard(said: readonly Said[]): { printed: string[]; warnings: string[] } {
  const printed: string[] = [];
  const warnings: string[] = [];
  for (const [severity, text] of said) {
    const message = text.trimEnd();
    // A message that ends in a line break has an empty line after it.
    const after = /\n\s*$/.test(text) ? "\n" : "";
    if (severity === "error" || message === "" || PROGRESS.test(message)) continue;
    if (WARNING.test(message)) warnings.push(message.replace(WARNING, ""));
    else printed.push(`${message}${after}`);
  }
  return { printed, warnings };
}

/** Messages as one text, the ones past the most counted in its last line. */
export function printedText(printed: readonly string[]): string {
  const shown = printed.slice(0, MAX_MESSAGES);
  const more = printed.length - shown.length;
  if (more > 0) shown.push(`${more} more ${more === 1 ? "message is" : "messages are"} not shown.`);
  return `${shown.join("\n").trimEnd()}\n`;
}

/** The line of a place as the reader counts it, when `firstLine` lines are hidden before the code. */
export function lineName(line: number, firstLine: number): string {
  return line < firstLine ? "the hidden lines before the code" : `line ${line - firstLine + 1}`;
}

/** A tag's id holds the goal it is in and the name it marks: `<goal>.<count>:<name>`. */
export const tagId = (goal: number, count: number, name: string): string =>
  `${goal}.${count}:${name}`;

/** The goal and the name of a tag's id; undefined for an id this worker did not make. */
export function parseTagId(id: string): { goal: number; name: string } | undefined {
  const m = /^(\d+)\.\d+:(.+)$/s.exec(id);
  return m ? { goal: Number(m[1]), name: m[2] as string } : undefined;
}

/** The goals item's id holds where they were asked: `goals@<line>:<character>`. */
export const goalsId = (position: Position): string =>
  `goals@${position.line}:${position.character}`;

/** Where goals were asked, from the item's id; undefined for an id this worker did not make. */
export function parseGoalsId(id: string): Position | undefined {
  const m = /^goals@(\d+):(\d+)$/.exec(id);
  return m ? { line: Number(m[1]), character: Number(m[2]) } : undefined;
}

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The rows over a goal's line, as Abella prints them: variables by type, then hypotheses. */
const rows = (goal: Goal): [names: string[], text: string][] => [
  ...goal.variables,
  ...goal.instances.map(([name, term]): [string[], string] => [[name], `= ${term}`]),
  ...goal.hypotheses,
];

/**
 * The goals of a proof as the goals kind, in Abella's order: the one the next tactic works on,
 * then those that wait. Each name of a formula is a tag. Within the kind's limits whatever
 * Abella gives: what is past them is counted in a last line of text.
 */
export function goalsItems(proof: Proof, position: Position): Item[] {
  const left: string[] = [];
  let tagged = 0;
  const formula = (goal: number, text: string) => {
    const bound = boundIn(text);
    const tags = [];
    for (const n of namesOf(text)) {
      if (tagged >= MAX_TAGS) break;
      const id = tagId(goal, tagged, n.name);
      if (bound.has(n.name) || id.length > MAX_TAG_ID_LENGTH) continue;
      tags.push({ id, from: n.from, to: n.to });
      tagged++;
    }
    return tags.length > 0 ? { text, tags } : { text };
  };
  const shown = proof.goals.slice(0, MAX_GOALS);
  const hidden = proof.hidden + proof.goals.length - shown.length;
  if (hidden > 0) left.push(`${count(hidden, "more subgoal")} not shown.`);
  if (!proof.focused)
    left.push(
      proof.bullet
        ? `This part is proved. The bullet ${proof.bullet} takes the next subgoal.`
        : "This part is proved.",
    );
  const goals = shown.map((goal, i) => {
    const all = rows(goal);
    const name = goal.name === "" ? "" : `Subgoal ${goal.name}`;
    if (all.length > MAX_HYPOTHESES)
      left.push(
        `${name || "The goal"}: ${count(all.length - MAX_HYPOTHESES, "more row")} not shown.`,
      );
    return {
      ...(name ? { name: name.slice(0, MAX_GOAL_NAME_LENGTH) } : {}),
      hypotheses: all.slice(0, MAX_HYPOTHESES).map(([names, text]) => {
        const some = names.slice(0, MAX_HYPOTHESIS_NAMES);
        if (names.length > some.length)
          some[some.length - 1] = names.slice(some.length - 1).join(", ");
        return {
          names: some.map((n) => n.slice(0, MAX_HYPOTHESIS_NAME_LENGTH)),
          type: formula(i, text),
        };
      }),
      conclusion: formula(i, goal.conclusion),
    };
  });
  const items: Item[] = [];
  if (goals.length > 0) items.push({ id: goalsId(position), kind: GOALS_KIND, data: { goals } });
  if (left.length > 0) items.push({ kind: "text/plain", data: `${left.join("\n")}\n` });
  return items;
}

/** What a goal itself says of a name: a variable's type or a hypothesis. */
export function inGoal(goal: Goal | undefined, name: string): string | undefined {
  for (const [names, type] of goal?.variables ?? [])
    if (names.includes(name)) return `${name} : ${type}`;
  for (const [names, text] of goal?.hypotheses ?? [])
    if (names.includes(name)) return `${name} : ${text}`;
  return undefined;
}

/** A text of Abella as Markdown code, in a fence longer than any in it. */
export function fenced(text: string): string {
  const fence = "`".repeat(
    Math.max(3, ...[...text.matchAll(/`+/g)].map(([ticks]) => ticks.length + 1)),
  );
  return `${fence}abella\n${text}\n${fence}`;
}

const KINDS: Record<string, string> = {
  proved: "A theorem, proved.",
  skip: "A theorem. Its proof has a skip.",
  axiom: "An axiom: assumed, not proved.",
};

/** What a name stands for, as Markdown. */
export const described = ({ kind, text }: { kind: string; text: string }): string =>
  KINDS[kind] ? `${fenced(text)}\n\n${KINDS[kind]}` : fenced(text);
