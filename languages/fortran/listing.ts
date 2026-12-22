/**
 * What Flang makes of a program on the way to its WebAssembly, for reading: the syntax tree and the
 * program in Flang's own intermediate language. LLVM's texts are shown as the C package shows them
 * (../cc/listing.ts).
 */
import type { Item } from "@paidia/protocol";

interface Node {
  label: string;
  children?: Node[];
}

/**
 * `-fdebug-dump-parse-tree`: a node a line, as deep as it has bars. A line may name several, each the
 * only one in the last: `ProgramUnit -> MainProgram`.
 */
export function syntaxTree(output: string): Item {
  const root: Node = { label: "Program", children: [] };
  /** The nodes that are open, by their depth. */
  const open: Node[] = [root];
  for (const line of output.split("\n")) {
    const [, bars = "", label = ""] = /^((?:\| )*)(\S.*?)(?: ->)? *$/.exec(line) ?? [];
    if (label === "" || label.startsWith("=====")) continue;
    // The first line names the whole besides.
    const node: Node = { label: label.replace(/^Program -> /, "") };
    const depth = bars.length / 2;
    const parent = open[depth] ?? root;
    parent.children = [...(parent.children ?? []), node];
    open.length = depth + 1;
    open.push(node);
  }
  return { kind: "application/vnd.playground.tree+json", data: root };
}

/** `-emit-hlfir`, without what describes the machine and what Flang names only for itself. */
export function hlfir(output: string): Item {
  const text = output
    .replace(/^(?:module attributes|module) \{?.*\{$/m, "module {")
    .replace(
      /^ +(?:fir\.global|func\.func private) .*(?:\{\n(?: {4,}.*\n)* {2}\}\n|(?<!\{)\n)/gm,
      (part) =>
        /@_QM__fortran|@_QQcl|\.dt\.|EX[a-z]+X/.test(part.split("\n")[0] ?? "") ? "" : part,
    );
  return { kind: "application/vnd.playground.code+json", data: { language: "text", text } };
}
