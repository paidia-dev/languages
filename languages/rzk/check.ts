/**
 * The worker of the Rzk package that serves the outputs. `run` checks the file; `goals` shows what
 * a hole needs and what it may use; `diagrams` draws the definitions that map from a cube. Each
 * takes an instance of its own (./engine.ts), so runs of the playgrounds that share this worker
 * never mix. A classic worker: a module worker made from a blob: URL does not start in Chromium
 * inside the frame's opaque origin.
 *
 * Nothing can interrupt a check inside one definition; the host's timeout restarts the worker (the
 * framework's docs/protocol.md §4.4). Each definition is a step, so the limit holds for one.
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { printer } from "../print.ts";
import { drawings } from "./diagram.ts";
import { type Answer, loadRzk, run } from "./engine.ts";
import { diagnostics, GOALS_KIND, goalOf, holesOf, MAIN, progress, summary } from "./messages.ts";
import source from "./source.json" with { type: "json" };
import { commands } from "./words.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

const text = (data: string): Item => ({ kind: "text/plain", data });

const fails = (answer: Answer) =>
  !("diagnostics" in answer) || answer.diagnostics.some((d) => d.severity === "error");

/** How many commands are in the hidden lines before the reader's code. */
const hidden = (document: string, firstLine: number) =>
  commands(document.split("\n").slice(0, firstLine).join("\n"));

/** What Rzk found, as one item, if it found anything. */
function found(document: string, answer: Answer, firstLine: number): Item[] {
  const data = diagnostics(document, answer, firstLine);
  return data.length > 0 ? [{ kind: "application/vnd.playground.diagnostics+json", data }] : [];
}

function start(module: WebAssembly.Module) {
  serve({
    name: "rzk",
    version: source.version,
    outputs: source.outputs as OutputDecl[],
    produce: {
      run: async ({ document, firstLine, emit, step, signal }) => {
        const out = printer(emit);
        const log = progress(
          { step, print: (t) => out.print("stdout", t) },
          hidden(document.text, firstLine),
        );
        const answer = await run(module, "check", [[MAIN, document.text]], log, signal);
        if (signal.aborted) return "error";
        out.flush();
        const items = found(document.text, answer, firstLine);
        return fails(answer)
          ? { status: "error", items }
          : { status: "ok", items: [text(summary(answer, firstLine)), ...items] };
      },

      goals: async ({ document, firstLine, range, step, signal }) => {
        const log = progress({ step, print: () => {} });
        const answer = await run(module, "check", [[MAIN, document.text]], log, signal);
        const holes = holesOf(answer, firstLine);
        if (holes.length === 0)
          return fails(answer)
            ? { status: "error", items: found(document.text, answer, firstLine) }
            : { status: "ok", items: [text("No holes. Write `?` where a term is missing.\n")] };
        // The hole under the cursor, or else every one.
        const at = range?.start;
        const marked = holes.map((hole) => ({
          hole,
          range: diagnostics(document.text, { diagnostics: [hole] })[0]?.range,
        }));
        const here = marked.filter(
          ({ range: r }) =>
            at &&
            r?.start.line === at.line &&
            r.start.character <= at.character &&
            at.character <= r.end.character,
        );
        return {
          status: "ok",
          items: (here.length > 0 ? here : marked).flatMap(({ hole }): Item[] => {
            const { data, left } = goalOf(hole.hole);
            return [{ kind: GOALS_KIND, data }, ...(left ? [text(left)] : [])];
          }),
        };
      },

      diagrams: async ({ document, firstLine, emit, step, signal }) => {
        let drawn = 0;
        const log = drawings(
          {
            step,
            draw: (name, svg) => {
              drawn += 1;
              emit([text(`${name}\n`), { kind: "image/svg+xml", data: svg }]);
            },
          },
          hidden(document.text, firstLine),
        );
        const answer = await run(module, "draw", [[MAIN, document.text]], log, signal);
        if (signal.aborted) return "error";
        if (fails(answer))
          return { status: "error", items: found(document.text, answer, firstLine) };
        if (drawn > 0) return "ok";
        return {
          status: "ok",
          items: [text("No diagrams. Rzk draws a definition that maps from a cube or a shape.\n")],
        };
      },
    },
  });
}

world.starting(loadRzk().then(start));
