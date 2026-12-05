/**
 * A derivation as a tree item, read from deduxit's description of its
 * drawing.
 *
 * Every drawing deduxit makes of a tree-shaped derivation (a sequent
 * derivation, a natural deduction tree, a typing derivation, a modal one)
 * carries a `<desc>` for a screen reader, one line per inference, numbered in
 * the order of the drawing, each after the inferences it follows from:
 *
 *   1. a ⊢ b, a, by ax.
 *   2. ⊢ a → b, a, by →R from 1.
 *   3. a ∧ b ⊢ b, open.
 *   4. ⊢ c, by ∧R from 2 and 3.
 *
 * The last line is the conclusion. deduxit has no structured form of the
 * derivation's text that every suite shares, so this is it (the framework's docs/plan.md D37).
 */
import type { Tree } from "@code-playgrounds/protocol";

export interface Inference {
  number: number;
  /** The sequent or judgement. */
  text: string;
  /** The rule's name; `undefined` for an open goal. */
  rule: string | undefined;
  /** The numbers of the inferences it follows from. */
  premises: number[];
  open: boolean;
}

const LINE = /^(\d+)\. (.*), (?:(open)|by (.+?)(?: from (.+?))?)\.$/;

/** The inferences of a description, or none where it is not a derivation's. */
export function inferencesOf(description: string): Inference[] {
  const found: Inference[] = [];
  for (const line of description.split("\n")) {
    const match = LINE.exec(line.trim());
    if (!match) continue;
    found.push({
      number: Number(match[1]),
      text: match[2] ?? "",
      rule: match[4],
      premises: [...(match[5] ?? "").matchAll(/\d+/g)].map((n) => Number(n[0])),
      open: match[3] === "open",
    });
  }
  return found;
}

/**
 * The tree of a derivation: the conclusion at the root, the premises below.
 * `label` words each node; an open goal's `kind` is `open`, an axiom or
 * hypothesis `leaf`, and a rule `rule`.
 */
export function treeOf(
  inferences: Inference[],
  label: (inference: Inference) => string = (i) => (i.rule ? `${i.text}    ${i.rule}` : i.text),
): Tree | undefined {
  const byNumber = new Map(inferences.map((i) => [i.number, i]));
  const conclusion = inferences.at(-1);
  if (!conclusion) return undefined;
  const build = (inference: Inference, seen: Set<number>): Tree => {
    const children = inference.premises
      .filter((n) => !seen.has(n))
      .map((n) => byNumber.get(n))
      .filter((i): i is Inference => i !== undefined)
      .map((i) => build(i, new Set([...seen, inference.number])));
    return {
      label: label(inference),
      kind: inference.open ? "open" : children.length === 0 ? "leaf" : "rule",
      ...(children.length > 0 ? { children } : {}),
    };
  };
  return build(conclusion, new Set());
}
