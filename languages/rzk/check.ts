/**
 * The worker of the Rzk package that serves the outputs. `run` checks the file; `goals` shows what
 * a hole needs and what it may use; `diagrams` draws the definitions that map from a cube. Each
 * takes an instance of its own (./engine.ts), so runs of the playgrounds that share this worker
 * never mix. A classic worker: a module worker made from a blob: URL does not start in Chromium
 * inside the frame's opaque origin.
 *
 * A check runs in turns with the worker's other work, so Stop and the host's timeout end it at once
 * (the framework's docs/protocol.md §4.4). Each definition is a step, so the limit holds for one.
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { printer } from "../print.ts";
import { drawings } from "./diagram.ts";
import { type Answer, loadRzk, run } from "./engine.ts";
import {
  diagnostics,
  fails,
  GOALS_KIND,
  goalOf,
  holesOf,
  MAIN,
  plural,
  progress,
  summary,
} from "./messages.ts";
import source from "./source.json" with { type: "json" };
import { commands } from "./words.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

const text = (data: string): Item => ({ kind: "text/plain", data });

/** How far apart steps are named, in milliseconds; the host takes at most 100 a second. */
const STEP = 50;

/** Names the steps that last, not each of many short ones. `end` names no more. */
function paced(step: (name: string) => void) {
  let named = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tell = (name: string) => {
    named = performance.now();
    step(name);
  };
  return {
    step(name: string) {
      clearTimeout(timer);
      const wait = named + STEP - performance.now();
      if (wait <= 0) tell(name);
      else timer = setTimeout(tell, wait, name);
    },
    end: () => clearTimeout(timer),
  };
}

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
        const steps = paced(step);
        const log = progress(
          { step: steps.step, print: (t) => out.print("stdout", t) },
          commands(document.text, firstLine),
        );
        const answer = await run(module, "check", [[MAIN, document.text]], log, signal);
        steps.end();
        if (signal.aborted) return "error";
        out.flush();
        const items = found(document.text, answer, firstLine);
        return fails(answer)
          ? { status: "error", items }
          : { status: "ok", items: [text(summary(document.text, answer, firstLine)), ...items] };
      },

      goals: async ({ document, firstLine, range, step, signal }) => {
        const steps = paced(step);
        const log = progress({ step: steps.step, print: () => {} });
        const answer = await run(module, "check", [[MAIN, document.text]], log, signal);
        steps.end();
        const { holes, hidden } = holesOf(answer, firstLine);
        const before = `${plural(hidden, "hole")} in the hidden lines before the code.\n`;
        const errors = fails(answer) ? found(document.text, answer, firstLine) : [];
        const status = fails(answer) ? "error" : "ok";
        if (holes.length === 0)
          return {
            status,
            items:
              errors.length > 0
                ? errors
                : [text(hidden > 0 ? before : "No holes. Write `?` where a term is missing.\n")],
          };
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
        const goals = (here.length > 0 ? here : marked).flatMap(({ hole }): Item[] => {
          const { data, left } = goalOf(hole.hole);
          return [{ kind: GOALS_KIND, data }, ...(left ? [text(left)] : [])];
        });
        return { status, items: [...goals, ...(hidden > 0 ? [text(before)] : []), ...errors] };
      },

      diagrams: async ({ document, firstLine, emit, step, signal }) => {
        let drawn = 0;
        const steps = paced(step);
        const log = drawings(
          {
            step: steps.step,
            draw: (name, svg) => {
              drawn += 1;
              emit([text(`${name}\n`), { kind: "image/svg+xml", data: svg }]);
            },
          },
          commands(document.text, firstLine),
        );
        const answer = await run(module, "draw", [[MAIN, document.text]], log, signal);
        steps.end();
        if (signal.aborted) return "error";
        if (fails(answer))
          return { status: "error", items: found(document.text, answer, firstLine) };
        if (drawn > 0) return "ok";
        // Its other values are "none" and "latex".
        const off = /#(?:set-option\s+"render"\s*=\s*"(?!svg")|unset-option\s+"render")/.test(
          document.text,
        );
        return {
          status: "ok",
          items: [
            text(
              off
                ? "No diagrams: the text turns them off with its option `render`.\n"
                : "No diagrams. Rzk draws a definition that maps from a cube or a shape.\n",
            ),
          ],
        };
      },
    },
  });
}

world.starting(loadRzk().then(start));
