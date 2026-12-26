/**
 * Changes rules of a vendored TextMate grammar. Python's, JavaScript's and TypeScript's are written another
 * way, so that the framework can compile the grammar when the package is built (its D121; docs/plan.md L73):
 * a page then loads expressions, not the translator that makes them. ClojureScript's and Prolog's get a rule
 * for characters. The changes of a grammar are in `languages/<id>/grammar-rules.ts`.
 */

/** A rule of a TextMate grammar, as far as a change names it. */
export interface Rule {
  match?: string;
  begin?: string;
  end?: string;
  captures?: Record<string, unknown>;
  beginCaptures?: Record<string, unknown>;
  patterns?: Rule[];
  [key: string]: unknown;
}

/** By a rule's `match`, `begin` or `end`, as the grammar has it: what takes the place of each such rule. */
export type Changes = Record<string, (rule: Rule) => Rule>;

/** The grammar with its rules changed. It throws if no rule has one of the patterns. */
export function withRules<T>(grammar: T, changes: Changes): T {
  const found = new Set<string>();
  const changed = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(changed);
    if (typeof value !== "object" || value === null) return value;
    const rule = Object.fromEntries(
      Object.entries(value).map(([key, part]) => [key, changed(part)]),
    ) as Rule;
    const pattern = [rule.match, rule.begin, rule.end].find(
      (one) => typeof one === "string" && Object.hasOwn(changes, one),
    );
    if (pattern === undefined) return rule;
    found.add(pattern);
    return changes[pattern]?.(rule);
  };
  const result = changed(grammar) as T;
  for (const pattern of Object.keys(changes))
    if (!found.has(pattern)) throw new Error(`the grammar has no rule with ${pattern}`);
  return result;
}
