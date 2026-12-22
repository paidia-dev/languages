/**
 * The run worker of the Logo package: `run` runs the program with jslogo (interpreter.ts) in a
 * fresh interpreter: streams what it prints (`text/x-ansi`), and shows the turtle's drawing when
 * it ends (`image/svg+xml`, drawing.ts), if it drew. An error ends the run: jslogo's message with
 * its place and the procedure calls it came through on stderr, and a diagnostic. READLIST and
 * READWORD read the lines of the reader's input text. WAIT does not wait.
 *
 * jslogo gives way to other work as it runs. So a program without an end, such as an animation
 * with FOREVER, is stopped here after `limitMs` and its drawing shown; the host's timeout is for
 * one that does not give way.
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { Drawing } from "./drawing.ts";
import {
  type Failure,
  failure,
  follow,
  isStopped,
  loadLogo,
  type Stream,
  stopper,
} from "./interpreter.ts";
import { diagnostic, report } from "./places.ts";

declare const __LOGO_VERSION__: string;

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** The canvas, in turtle steps. The turtle starts in its middle. */
const SIZE = 600;
/** How many writes are sent as they come, before they are gathered. */
const AT_ONCE = 100;
/** The names of jslogo's palette that a text can have; the rest leave it as it is. */
const ANSI = new Map(
  Object.entries({
    ...{ red: 31, green: 32, yellow: 33, blue: 34, magenta: 35, purple: 35 },
    ...{ cyan: 36, white: 37, gray: 90, lime: 92 },
  }),
);

/** `config.json`: `limitMs` is how long a program may run. */
interface Config {
  outputs: OutputDecl[];
  limitMs: number;
}

const WAIT = Object.assign((_time: unknown) => {}, {
  minimum: 1,
  default: 1,
  maximum: 1,
  primitive: true,
});

async function start({ outputs, limitMs }: Config) {
  const { LogoInterpreter, newTurtle } = loadLogo();

  serve({
    name: "logo",
    version: __LOGO_VERSION__,
    outputs,
    produce: {
      run: async ({ document, context, firstLine, emit, stdin, signal }) => {
        let pending = "";
        // A program that never ends (the timeout) shows what it printed before: the first writes
        // go at once, and only one that prints much has the rest sent every 40 ms.
        let writes = 0;
        let flushed = 0;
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
            const text = texts.join("");
            const code = ANSI.get(stream.color.toLowerCase());
            pending += code ? `\x1b[${code}m${text}\x1b[39m` : text;
            if (writes++ < AT_ONCE || performance.now() - flushed > 40) flush();
          },
          clear: () => {},
          color: "#000000",
          textsize: 13,
          font: "monospace",
        };

        const canvas = new Drawing(SIZE, SIZE);
        const over = new Drawing(SIZE, SIZE, false);
        const { turtle, show } = newTurtle(canvas, over, SIZE, SIZE);
        const { x, y, r } = turtle;
        const logo = new LogoInterpreter(turtle, stream);
        // The drawing is shown when the program ends, so pausing between its steps shows nothing.
        logo.routines.set("wait", WAIT);

        let stopped = false;
        const stop = stopper(logo);
        signal.addEventListener("abort", stop);
        const timer = setTimeout(() => {
          stopped = true;
          stop();
        }, limitMs);
        let failed: Failure | undefined;
        try {
          for (const c of context)
            if (c.role === "prelude" || c.role === "setup") await logo.run(c.text);
          follow(logo, document.text);
          await logo.run(document.text);
        } catch (error) {
          if (!isStopped(error)) failed = failure(error);
        } finally {
          clearTimeout(timer);
          signal.removeEventListener("abort", stop);
        }
        flush();

        const items: Item[] = [];
        if (canvas.drawn || turtle.x !== x || turtle.y !== y || turtle.r !== r) {
          show();
          items.push({ kind: "image/svg+xml", data: await canvas.svg(over) });
        }
        if (stopped)
          items.push({
            kind: "text/x-ansi",
            data: {
              stream: "stderr",
              text: `Stopped after ${limitMs / 1000} seconds, as long as this page lets a program run.\n`,
            },
          });
        if (!failed) return { status: stopped ? "error" : "ok", items };
        items.push({
          kind: "text/x-ansi",
          data: { stream: "stderr", text: report(failed, document.text, firstLine) },
        });
        const mark = failed.at && diagnostic(failed, document.text);
        if (mark && mark.range.start.line >= firstLine)
          items.push({ kind: "application/vnd.playground.diagnostics+json", data: [mark] });
        return { status: "error", items };
      },
    },
  });
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<Config>)
    .then(start),
);
