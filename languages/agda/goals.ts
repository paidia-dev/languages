/**
 * A hole's goal as the goals kind (the framework's D95): the names in scope over the goal's
 * type, each name in a type a tag whose id holds the name, `<count>:<name>`. Within the kind's
 * limits whatever Agda prints: hypotheses past `LIMITS.hypotheses` are counted in a line of
 * text, and the tags past `MAX_TAGS` are left out (their text stays).
 */
import { type KnownKind, MAX_TAGS } from "@paidia/protocol";
import type { GoalContext } from "./messages.ts";
import { nameSpans } from "./names.ts";

/** The goals kind; the protocol's public names hold it only as a key of `KINDS`. */
export const GOALS_KIND = "application/vnd.playground.goals+json" satisfies KnownKind;

/**
 * The goals kind's limits besides `MAX_TAGS` (the protocol's §5.3), which its public names do
 * not hold: goals in an item, hypotheses in a goal, names in a hypothesis, a name's length.
 */
export const LIMITS = { goals: 200, hypotheses: 1000, names: 64, name: 256 } as const;

/** The name a tag's id holds; undefined for an id this worker did not make. */
export function tagName(id: string): string | undefined {
  return /^\d+:(.+)$/s.exec(id)?.[1];
}

/**
 * The names a tag's name is asked as: the name, and for a part of an operator (`+` of
 * `n + m`, `¬` of `¬ p`, `!` of `n !`) the infix, prefix and postfix operators it may be a
 * part of.
 */
export function namesFor(name: string): string[] {
  return name.includes("_") ? [name] : [name, `_${name}_`, `${name}_`, `_${name}`];
}

/** One goal and its context as the goals kind, and what did not fit in it, as text. */
export function goalData(
  type: string,
  context: GoalContext | undefined,
): { data: { goals: unknown[] }; left?: string } {
  let count = 0;
  const tagged = (text: string) => {
    const tags = [];
    for (const s of nameSpans(text)) {
      if (count >= MAX_TAGS) break;
      const id = `${count}:${s.name}`;
      if (id.length > LIMITS.name) continue;
      tags.push({ id, from: s.from, to: s.to });
      count++;
    }
    return tags.length > 0 ? { text, tags } : { text };
  };
  const inScope = (context?.entries ?? []).filter((e) => e.inScope);
  const shown = inScope.slice(0, LIMITS.hypotheses);
  const data = {
    goals: [
      {
        hypotheses: shown.map((e) => ({
          names: [e.name.slice(0, LIMITS.name)],
          type: tagged(e.type),
        })),
        conclusion: tagged(context?.type ?? type),
      },
    ],
  };
  const more = inScope.length - shown.length;
  if (more === 0) return { data };
  return { data, left: `${more} more ${more === 1 ? "name" : "names"} in scope\n` };
}
