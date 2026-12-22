/**
 * The run worker of the Logo package: `run` runs the program with jslogo (interpreter.ts) in a
 * fresh interpreter: streams what it prints (`text/x-ansi`), and shows the turtle's drawing when
 * it ends (`image/svg+xml`, drawing.ts), if it drew. An error ends the run: jslogo's message with
 * its place and the procedure calls it came through on stderr, and a diagnostic. READLIST and
 * READWORD read the lines of the reader's input text. WAIT does not wait.
 *
 * jslogo gives way to other work as it runs. So a program without an end, such as an animation
 * with FOREVER, is stopped here after `LIMIT` and its drawing shown; the host's timeout is for one
 * that does not give way.
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { Drawing } from "./drawing.ts";
import { type Failure, failure, follow, loadLogo, type Stream } from "./interpreter.ts";
import { diagnostic, report } from "./places.ts";

declare const __LOGO_VERSION__: string;

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** The canvas, in turtle steps. The turtle starts in its middle. */
const SIZE = 600;
/** How long a program may run, in milliseconds. */
const LIMIT = 15_000;

const WAIT = Object.assign((_time: unknown) => {}, {
  minimum: 1,
  default: 1,
  maximum: 1,
  primitive: true,
});

/** What of a turtle tells whether it was used. */
interface Turtle {
  x: number;
  y: number;
  r: number;
}

async function start(outputs: OutputDecl[]) {
  let drawTurtle = () => {};
  const { LogoInterpreter, CanvasTurtle } = loadLogo((callback) => {
    drawTurtle = callback;
  });

  serve({
    name: "logo",
    version: __LOGO_VERSION__,
    outputs,
    produce: {
      run: async ({ document, context, emit, stdin, signal }) => {
        let pending = "";
        // Output is sent at most every 40 ms, but the first write at once: a
        // program that then never ends (the timeout) still shows it.
        let flushed = Number.NEGATIVE_INFINITY;
        const flush = () => {
          if (pending === "") return;
          emit([{ kind: "text/x-ansi", data: { stream: "stdout", text: pending } }]);
          pending = "";
          flushed = performance.now();
        };
        const lines = (stdin ?? "").replace(/\r?\n$/, "").split(/\r?\n/);
        const stream: Stream = {
          read: async (prompt) => {
            if (prompt) stream.write(prompt, " ");
            return lines.shift() ?? "";
          },
          write: (...texts) => {
            pending += texts.join("");
            if (performance.now() - flushed > 40) flush();
          },
          clear: () => {},
          color: "#000000",
          textsize: 13,
          font: "monospace",
        };

        const canvas = new Drawing(SIZE, SIZE);
        const over = new Drawing(SIZE, SIZE, false);
        const turtle = new CanvasTurtle(canvas, over, SIZE, SIZE) as Turtle;
        const { x, y, r } = turtle;
        const logo = new LogoInterpreter(turtle, stream);
        // The drawing is shown when the program ends, so pausing between its steps shows nothing.
        logo.routines.set("wait", WAIT);

        let stopped = false;
        const stop = () => logo.bye();
        signal.addEventListener("abort", stop);
        const timer = setTimeout(() => {
          stopped = true;
          stop();
        }, LIMIT);
        let failed: Failure | undefined;
        try {
          for (const c of context)
            if (c.role === "prelude" || c.role === "setup") await logo.run(c.text);
          follow(logo, document.text);
          await logo.run(document.text);
        } catch (error) {
          failed = failure(error);
        } finally {
          clearTimeout(timer);
          signal.removeEventListener("abort", stop);
        }
        flush();

        const items: Item[] = [];
        if (canvas.drawn || turtle.x !== x || turtle.y !== y || turtle.r !== r) {
          drawTurtle();
          items.push({ kind: "image/svg+xml", data: await canvas.svg(over) });
        }
        if (stopped)
          items.push({
            kind: "text/x-ansi",
            data: { stream: "stderr", text: `Stopped after ${LIMIT / 1000} seconds.\n` },
          });
        if (!failed) return { status: stopped ? "error" : "ok", items };
        items.push({
          kind: "text/x-ansi",
          data: { stream: "stderr", text: report(failed, document.text) },
        });
        if (failed.at)
          items.push({
            kind: "application/vnd.playground.diagnostics+json",
            data: [diagnostic(failed, document.text)],
          });
        return { status: "error", items };
      },
    },
  });
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<{ outputs: OutputDecl[] }>)
    .then((config) => start(config.outputs)),
);
