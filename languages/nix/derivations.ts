/** Which derivation needs which, as a graph, from what `nix derivation show` prints. */
import type { Item } from "@paidia/protocol";

/** Derivations of one drawing: of more, only the JSON is shown. */
const MOST = 60;

/** By the file of a derivation, `<hash>-<name>.drv`: those that it needs, with the outputs. */
type Derivations = Record<string, { inputs: { drvs: Record<string, { outputs: string[] }> } }>;

/**
 * The graph, if a derivation needs another: from each to those, with the names of the outputs that are not
 * just `out`. One that is needed is there too where the JSON, which has only the value's own, lacks it.
 */
export function needs(json: string): Item[] {
  const { derivations } = JSON.parse(json) as { derivations: Derivations };
  const edges = Object.entries(derivations).flatMap(([from, { inputs }]) =>
    Object.entries(inputs.drvs).map(([to, { outputs }]) => ({
      from,
      to,
      ...(outputs.join() === "out" ? {} : { label: outputs.join(", ") }),
    })),
  );
  const files = [...new Set([...Object.keys(derivations), ...edges.map(({ to }) => to)])];
  if (edges.length === 0 || files.length > MOST) return [];
  const nodes = files.map((id) => ({ id, label: id.replace(/^\w+-|\.drv$/g, "") }));
  return [
    { kind: "application/vnd.playground.graph+json", data: { layout: "layered", nodes, edges } },
  ];
}
