/**
 * The worker of the Twelf package that serves the outputs. Each checks the whole signature and runs
 * its queries, in a worker of its own (./signature.ts), so runs of the playgrounds that share this
 * one never mix, and one that is stopped, or takes longer than the output's `timeoutMs` for a
 * declaration or an answer, ends alone. `run` shows what Twelf prints: the declarations with what it
 * reconstructed, the answers and the theorems; `answers` shows those of the queries alone,
 * `theorems` what it proved about the signature: modes, worlds, termination, coverage and totality.
 * Of the hidden lines before the reader's code only the errors are shown.
 *
 * A classic worker: a module worker made from a blob: URL does not start in Chromium inside the
 * frame's opaque origin.
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { type Diagnostic, type ProduceContext, type Produced, serve } from "@paidia/worker";
import { nested } from "../nested.ts";
import { printer } from "../print.ts";
import { type End, loadTwelf } from "./engine.ts";
import { diagnostic, type Message, type Part, sorter, stopped } from "./messages.ts";
import type { Job, Said } from "./signature.ts";
import source from "./source.json" with { type: "json" };

/** How often a step is named, in milliseconds; the host takes at most 100 a second. */
const STEP = 50;
/** After how long the last lines are shown, in milliseconds: a search may go on for ever after them. */
const QUIET = 100;

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** Checks a signature: `said` gets each message as Twelf hands it over. */
type Check = (
  text: string,
  hidden: number,
  signal: AbortSignal,
  said: (message: Message) => void,
) => Promise<End>;

async function loadCheck(): Promise<Check> {
  const [module, script] = await Promise.all([
    loadTwelf(),
    fetch("signature.js").then((r) => r.text()),
  ]);
  const start = await nested(new Blob([script], { type: "text/javascript" }));
  return async (text, hidden, signal, said) => {
    const worker = start();
    try {
      return await new Promise<End>((resolve, reject) => {
        const stop = () => reject(new Error("The run was stopped"));
        if (signal.aborted) stop();
        signal.addEventListener("abort", stop, { once: true });
        worker.listen(
          (heard: Said) => {
            // A stopped run says no more.
            if (signal.aborted) return;
            if ("end" in heard) resolve(heard.end);
            else for (const message of heard.messages) said(message);
          },
          (message) =>
            resolve({ stopped: message || "the browser started no worker for the signature" }),
        );
        worker.send({ module, text, hidden } satisfies Job);
      });
    } finally {
      worker.end();
    }
  };
}

/** Checks the document, printing the parts named; `none` is said when there was nothing of them. */
async function produce(
  check: Check,
  { document, firstLine, emit, step, signal }: ProduceContext,
  parts: readonly Part[],
  none: string,
): Promise<Produced> {
  const out = printer(emit);
  const part = sorter();
  const errors: Diagnostic[] = [];
  let printed = false;
  let stepped = Number.NEGATIVE_INFINITY;
  let quiet: ReturnType<typeof setTimeout> | undefined;
  const show = () => {
    quiet = undefined;
    out.flush();
  };
  const end = await check(document.text, firstLine, signal, (message) => {
    const of = part(message);
    if (of === "error") {
      errors.push(...diagnostic(document.text, message, firstLine));
      return;
    }
    // Twelf says a query before it searches, and the rest when it is done: what takes long then is
    // what comes after it. A line of underscores ends a query.
    const query = of === "answers" && /^(?:%|\n)/.test(message.text);
    if (query || performance.now() - stepped > STEP) {
      stepped = performance.now();
      const name = message.text.trim().split("\n", 1)[0]?.slice(0, 80) ?? "";
      const done = name.startsWith("__") ? "the query" : `\`${name}\``;
      step(query ? name : `what follows ${done}`);
    }
    if (message.hidden || !parts.includes(of)) return;
    printed = true;
    out.print("stdout", message.text);
    quiet ??= setTimeout(show, QUIET);
  }).finally(() => clearTimeout(quiet));
  if ("stopped" in end) errors.push(stopped(document.text, end.stopped, end.line, firstLine));
  out.flush();
  const items: Item[] =
    errors.length > 0
      ? [{ kind: "application/vnd.playground.diagnostics+json", data: errors }]
      : printed
        ? []
        : [{ kind: "text/plain", data: none }];
  return { status: "status" in end ? end.status : "error", items };
}

function start(check: Check) {
  serve({
    name: "twelf",
    version: source.version,
    outputs: source.outputs as OutputDecl[],
    produce: {
      run: (ctx) =>
        produce(
          check,
          ctx,
          ["signature", "answers", "theorems"],
          "No declarations. Write one such as `nat : type.`\n",
        ),
      answers: (ctx) =>
        produce(
          check,
          ctx,
          ["answers"],
          "No queries. Write one such as `%query 1 * plus X Y (s z).`\n",
        ),
      theorems: (ctx) =>
        produce(
          check,
          ctx,
          ["theorems"],
          "Nothing to prove. `%mode`, `%worlds` and `%total` say what a family should satisfy.\n",
        ),
    },
  });
}

world.starting(loadCheck().then(start));
