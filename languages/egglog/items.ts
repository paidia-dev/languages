/** The items of a run: its verdicts, its error and its e-graph. */
import type { Item } from "@paidia/protocol";
import type { Engine, Outcome } from "./engine.ts";

export interface Verdict {
  name: string;
  ok: boolean;
}

export const verdicts = (checks: Verdict[]): Item => ({
  kind: "application/vnd.playground.verdicts+json",
  data: checks,
});

export function errorItems(outcome: Outcome): Item[] {
  const items: Item[] = [
    { kind: "text/x-ansi", data: { stream: "stderr", text: `${outcome.report ?? ""}\n` } },
  ];
  if (outcome.diagnostics.length > 0) {
    items.push({
      kind: "application/vnd.playground.diagnostics+json",
      data: outcome.diagnostics,
    });
  }
  return items;
}

export function graphItems(drawn: ReturnType<Engine["graph"]>, outcome: Outcome): Item[] {
  if (outcome.stopped) {
    return [{ kind: "text/plain", data: "There is no e-graph: egglog stopped, and lost it.\n" }];
  }
  if (!drawn?.graph) {
    return [
      {
        kind: "text/plain",
        data: "The program makes no term of a sort it declares, so its e-graph has no e-class.\n",
      },
    ];
  }
  const items: Item[] = [
    { kind: "application/vnd.playground.graph+json", data: { ...drawn.graph, layout: "layered" } },
  ];
  if (drawn.omitted.length > 0) {
    items.push({
      kind: "text/plain",
      data: `Drawn in part, for its size. Not all is here of: ${drawn.omitted.join(", ")}\n`,
    });
  }
  return items;
}
