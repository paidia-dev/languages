/**
 * The run worker of the Catala package. It runs every scope marked `#[test]` and shows what the trace of the
 * run holds (trace.ts): `result`, what each scope gave, and `why`, how. Every program of Catala ends, so an
 * edit may start a run too.
 */
import type { Item } from "@paidia/protocol";
import { type Diagnostic, serve, type Server } from "@paidia/worker";
import { note } from "../show.ts";
import { type Catala, catala, MAIN, parts, type Said } from "./engine.ts";
import { type Node, result, type Step, why } from "./trace.ts";

const NOTHING =
  "No scope runs. Write #[test] on the line above the declaration of a scope that takes no input.";

const tree = (data: Node): Item => ({ kind: "application/vnd.playground.tree+json", data });

/** At its first place; its message quotes the others. */
function diagnostic({ level, message: said, positions: [at] }: Said, text: string): Diagnostic {
  const place = (line = 1, column = 1) => ({ line: line - 1, character: column - 1 });
  const range = {
    start: place(at?.startLine, at?.startColumn),
    end: place(at?.endLine, at?.endColumn),
  };
  const { message, places } = parts(said, range, text);
  return {
    range,
    severity: level === "error" ? 1 : 2,
    source: "catala",
    message: [message, ...places.map(({ words }) => words)].join("\n"),
  };
}

function handlers({ interpret }: Catala): Server {
  let last: { text: string; calls: Step[]; wrong: Diagnostic[] } | undefined;
  /** The run of a text, which the outputs ask for one after the other. */
  const run = (text: string) => {
    if (last?.text !== text) {
      const { output, diagnostics } = interpret({ files: { [MAIN]: text } });
      last = {
        text,
        calls: output
          .split("\n")
          .filter(Boolean)
          .flatMap((line) => JSON.parse(line) as Step[]),
        // Its warnings are under the text.
        wrong: diagnostics
          .filter((said) => said.level === "error")
          .map((said) => diagnostic(said, text)),
      };
    }
    return last;
  };
  const shown = (text: string, nodes: (call: Step) => Node[]) => {
    const { calls, wrong } = run(text);
    const items = calls.flatMap(nodes).map(tree);
    if (wrong.length > 0)
      items.push({ kind: "application/vnd.playground.diagnostics+json", data: wrong });
    if (items.length === 0) items.push(note(NOTHING));
    return { status: wrong.length > 0 ? ("error" as const) : ("ok" as const), items };
  };
  return {
    name: "catala",
    sideBySide: ["result", "why"],
    produce: {
      result: ({ document }) =>
        shown(document.text, (call) => (call.value === undefined ? [] : [result(call)])),
      why: ({ document }) => shown(document.text, why),
    },
  };
}

serve(catala().then(handlers));
