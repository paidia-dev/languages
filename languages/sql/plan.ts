/** What `EXPLAIN QUERY PLAN` answers, as the tree that the program `sqlite3` prints of it. */
import type { Item, Range } from "@paidia/protocol";
import type { Statement } from "./engine.ts";

interface Step {
  label: string;
  children: Step[];
}

/** Runs the statement, whose rows are the steps: each with its number and that of the step it is a part of. */
export function planOf(statement: Statement, source: Range): Item {
  const data: Step = { label: "QUERY PLAN", children: [] };
  const steps = new Map<unknown, Step>();
  while (statement.step()) {
    const [id, parent, , detail] = statement.row();
    const step = { label: String(detail), children: [] };
    steps.set(id, step);
    (steps.get(parent) ?? data).children.push(step);
  }
  return { kind: "application/vnd.playground.tree+json", data, source };
}
