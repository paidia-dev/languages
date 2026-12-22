/**
 * The worker of the Twelf package that serves the outputs. Each checks the whole signature and runs
 * its queries, in an instance of its own (./engine.ts), so runs of the playgrounds that share this
 * worker never mix. `run` shows what Twelf prints: the declarations with what it reconstructed, the
 * answers and the theorems; `answers` shows those of the queries alone, `theorems` what it proved
 * about the signature: modes, worlds, termination, coverage and totality. Of the hidden lines before
 * the reader's code only the errors are shown.
 *
 * Nothing can interrupt Twelf inside one declaration, and a query may search for ever; the host's
 * Stop and its timeout restart the worker (the framework's docs/protocol.md §4.4). What Twelf says is
 * its progress, so the limit holds for the time between two steps.
 *
 * A classic worker: a module worker made from a blob: URL does not start in Chromium inside the
 * frame's opaque origin.
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { type Diagnostic, type ProduceContext, type Produced, serve } from "@paidia/worker";
import { printer } from "../print.ts";
import { loadTwelf, run } from "./engine.ts";
import { diagnostic, type Part, solvedNames, sorter, stopped } from "./messages.ts";
import source from "./source.json" with { type: "json" };

/** How often a step is named, in milliseconds; the host takes at most 100 a second. */
const STEP = 50;

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** Checks the document, printing the parts named; `none` is said when there was nothing of them. */
async function check(
  module: WebAssembly.Module,
  { document, firstLine, emit, step }: ProduceContext,
  parts: readonly Part[],
  none?: string,
): Promise<Produced> {
  const out = printer(emit);
  const part = sorter(solvedNames(document.text));
  const errors: Diagnostic[] = [];
  let printed = false;
  let stepped = Number.NEGATIVE_INFINITY;
  const said = (message: string, hidden: boolean) => {
    const of = part(message);
    if (of === "error") {
      errors.push(...diagnostic(document.text, message, firstLine));
      return;
    }
    // A query says which it is before it searches; the rest is said when it is done.
    const query = of === "answers" && /^(?:%|\n)/.test(message);
    if (query || performance.now() - stepped > STEP) {
      stepped = performance.now();
      step(message.trim().split("\n", 1)[0]?.slice(0, 80) || "the signature");
    }
    if (hidden || !parts.includes(of)) return;
    printed = true;
    out.print("stdout", message);
  };
  const end = await run(module, "check", document.text, said, firstLine);
  if ("stopped" in end) errors.push(stopped(end.stopped, firstLine));
  out.flush();
  const items: Item[] =
    errors.length > 0
      ? [{ kind: "application/vnd.playground.diagnostics+json", data: errors }]
      : printed || none === undefined
        ? []
        : [{ kind: "text/plain", data: none }];
  return { status: "status" in end ? end.status : "error", items };
}

function start(module: WebAssembly.Module) {
  serve({
    name: "twelf",
    version: source.version,
    outputs: source.outputs as OutputDecl[],
    produce: {
      run: (ctx) =>
        check(
          module,
          ctx,
          ["signature", "answers", "theorems"],
          "No declarations. Write one such as `nat : type.`\n",
        ),
      answers: (ctx) =>
        check(
          module,
          ctx,
          ["answers"],
          "No queries. Write one such as `%query 1 * plus X Y (s z).`\n",
        ),
      theorems: (ctx) =>
        check(
          module,
          ctx,
          ["theorems"],
          "Nothing to prove. `%mode`, `%worlds` and `%total` say what a family should satisfy.\n",
        ),
    },
  });
}

world.starting(loadTwelf().then(start));
