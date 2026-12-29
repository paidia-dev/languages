/**
 * clang's debug information, as it stands at the end of its text of LLVM's IR: numbered nodes that name each
 * other, such as `!5 = !DILocation(line: 4, scope: !3)`, and lists of them, `!6 = !{!4, !5}`.
 */
export type Nodes = ReadonlyMap<string, string>;

export function nodesOf(lines: readonly string[]): Nodes {
  const nodes = new Map<string, string>();
  for (const line of lines) {
    const node = /^(!\d+) = (?:distinct )?(!(?:DI\w+\(.*\)|\{.*\}))$/.exec(line);
    if (node) nodes.set(node[1] as string, node[2] as string);
  }
  return nodes;
}

/** What a node says under a name: a text in its quotes, a number, or another node's. */
export const field = (node: string, name: string) =>
  new RegExp(`\\b${name}: ("[^"]*"|!\\d+|\\d+)`).exec(node)?.[1];

/** The file of a node, by way of its scope if it names none. */
export function fileOf(nodes: Nodes, id: string | undefined): string {
  const node = id === undefined ? undefined : nodes.get(id);
  if (node === undefined) return "";
  if (node.startsWith("!DIFile")) return field(node, "filename")?.slice(1, -1) ?? "";
  return fileOf(nodes, field(node, "file") ?? field(node, "scope"));
}
