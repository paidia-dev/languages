/**
 * The run worker of the R package: serves `run` and `tree`.
 *
 * `run` runs the program as `Rscript main.R` does, in R as it starts (engine.ts), and streams what it
 * prints. R's messages (warnings, the error that ends the run) go to stderr in R's words, and to a
 * diagnostic at their line. Each page that the program draws is an item of its own: an empty one where it
 * begins, replaced once R has written it (plots.ts). The reader's input text is `file("stdin")`,
 * `readline()` and `stdin()`, their arguments are `commandArgs(TRUE)`.
 *
 * A library that the program names is loaded before the run. One that it names in a way that this does not
 * see (`library(paste0("MA", "SS"), character.only = TRUE)`) is loaded when R looks for it, and the
 * program starts again, its output so far withdrawn.
 *
 * `tree` does not run the program: a second R, started at the first of them, stays and parses.
 *
 * Nothing can interrupt R from outside, so a program that never ends is the host's timeout, which restarts
 * this worker (the framework's docs/protocol.md §4.4).
 */
import type { Item } from "@paidia/protocol";
import { serve, type Server } from "@paidia/worker";
import { endedWith, ending, withoutInput } from "../ended.ts";
import { allowance, type Printed } from "../gather.ts";
import { available } from "../libraries.ts";
import { loadR, Missing, type Outcome, type R, runner } from "./engine.ts";
import { after, diagnostics, problems, stopped } from "./messages.ts";
import { scan } from "./scan.ts";

interface Config {
  /** The packages of the site's, each with those it needs. */
  packages: Record<string, string[]>;
  /** Those that it named, without what they need. */
  asked: string[];
  /** What R's own device draws on, in points. */
  page: { width: number; height: number };
}

/** A piece of R's tree (editor.R): places from 1, both ends included. */
interface Piece {
  label: string;
  at: [line: number, column: number, line2: number, column2: number];
  children?: Piece[];
}

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";
const TREE = "application/vnd.playground.tree+json";
const SVG = "image/svg+xml";

/** A text in parts that a message can hold: the framework does not cut an item that has an id. */
function* pieces(text: string): Iterable<string> {
  for (let at = 0; at < text.length; ) {
    let end = at + 4_000_000;
    // Not between the halves of a character.
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1] as string)) end--;
    yield text.slice(at, end);
    at = end;
  }
}

/** As many characters are sent again with what the program prints after them. */
const LONG = 16_384;

/** What R says of a package that is not there, and of `install.packages`, which has no network. */
const LACKS = /there is no package called|unable to install packages/;

const lineCount = (text: string) => text.split("\n").length - 1;

async function start(): Promise<Server> {
  const [config, { make, bundles, need }] = await Promise.all([
    fetch("config.json").then((r) => r.json() as Promise<Config>),
    loadR(),
  ]);
  // Fetched while R starts, and waited for by the first run: any program may draw.
  const graphics = need("graphics");
  graphics.catch(() => {});
  const run = await runner(make);
  let parser: Promise<R> | undefined;

  const asked = available(config.asked.map((name) => ({ name, modules: [name] })));
  const there = `This playground has ${asked === "" ? "R's base packages, and no other" : `${asked}, besides R's base packages`}.\n`;

  const { width, height } = config.page;
  const blank = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}pt" height="${height}pt" viewBox="0 0 ${width} ${height}"/>`;

  return {
    name: "r",
    produce: {
      run: async (context) => {
        const { document, after, emit, stdin, argv, signal, step } = context;
        const noInput = withoutInput(context);
        const { text: program, firstLine, files } = document;
        const first = firstLine + 1;
        const last = lineCount(program) + 1 - (after ? lineCount(after) + 1 : 0);

        const named = scan([program, ...files.map((f) => f.text)].join("\n")).packages.flatMap(
          (name) => (Object.hasOwn(config.packages, name) ? (config.packages[name] ?? []) : []),
        );
        const wanted = [...new Set(named)].filter((name) => !bundles.has(name));
        if (wanted.length > 0) step(`loading ${wanted.join(", ")}`);
        await Promise.all([graphics, ...wanted.map(need)]);

        for (;;) {
          signal.throwIfAborted();
          let count = 0;
          let pending: Printed | undefined;
          // Not by `print`: another library may have the program start again, and only an item with an `id`
          // can be withdrawn. Such an item joins no other: a page sets it apart, and R writes each field of a
          // table alone. So the last item is sent again with what comes next, until it is `LONG`. Whole lines
          // go at once, but few of them; a part of a line goes 40 ms after the last or later.
          const may = allowance(50);
          let flushed = 0;
          let growing: Printed | undefined;
          const flush = () => {
            if (pending === undefined) return;
            const { stream } = pending;
            const grows = growing?.stream === stream;
            const text = (grows ? growing?.text : "") + pending.text;
            for (const [i, piece] of [...pieces(text)].entries()) {
              const op = grows && i === 0 ? "replace" : "append";
              const id = `item-${op === "replace" ? count - 1 : count++}`;
              emit([{ id, op, kind: "text/x-ansi", data: { stream, text: piece } }]);
            }
            growing = text.length < LONG ? { stream, text } : undefined;
            pending = undefined;
            flushed = performance.now();
          };
          const pages = new Map<string, string>();

          let outcome: Outcome;
          try {
            outcome = await run(program, {
              first,
              last,
              files: Object.fromEntries(files.map((f) => [f.name, f.text])),
              ...(stdin === undefined ? {} : { stdin }),
              atEnd() {
                flush();
                noInput();
              },
              ...(argv === undefined ? {} : { argv }),
              write(stream, text) {
                if (pending !== undefined && pending.stream !== stream) flush();
                pending = { stream, text: (pending?.text ?? "") + text };
                if (performance.now() - flushed > 40 || (text.endsWith("\n") && may())) flush();
              },
              plot(page, svg) {
                flush();
                growing = undefined;
                const id = pages.get(page);
                if (id === undefined) {
                  pages.set(page, `item-${count}`);
                  emit([{ id: `item-${count++}`, kind: SVG, data: svg ?? blank }]);
                } else if (svg !== undefined) emit([{ id, op: "replace", kind: SVG, data: svg }]);
              },
            });
          } catch (error) {
            if (error instanceof Missing) {
              const name = error.bundle;
              step(`loading ${name}`);
              await Promise.all((config.packages[name] ?? [name]).map(need));
              const clear = { kind: "text/x-ansi", data: null, op: "clear" } as const;
              emit(Array.from({ length: count }, (_, i) => ({ ...clear, id: `item-${i}` })));
              continue;
            }
            flush();
            const why = stopped(error);
            if (why === undefined) throw error;
            return { status: "error", items: [ending(`R stopped: ${why}.\n`)] };
          }
          flush();

          const { status, reports, saved } = outcome;
          const items: Item[] = saved.map((data) => ({ kind: SVG, data }));
          if (status !== 0 && !reports.some((r) => r.kind === "error"))
            items.push(ending(`${endedWith(status)}\n`));
          if (reports.some(({ message }) => LACKS.test(message))) items.push(ending(there));
          const data = diagnostics(reports, program, { first, last });
          if (data.length > 0) items.push({ kind: DIAGNOSTICS, data });
          return { status: status === 0 ? "ok" : "error", items };
        }
      },

      tree: async ({ document, signal }) => {
        parser ??= make({ PLAYGROUND_EDITOR: "1" });
        const mine = parser;
        const r = await mine;
        signal.throwIfAborted();
        let answer: { error?: string; tree?: Piece[] };
        try {
          answer = JSON.parse(r.call(".tree", document.text));
        } catch {
          r.end();
          if (parser === mine) parser = undefined;
          return {
            status: "error",
            items: [
              { kind: "text/plain", data: "R could not read this text: it is nested too deep." },
            ],
          };
        }
        if (answer.error !== undefined)
          return {
            status: "error",
            items: [{ kind: DIAGNOSTICS, data: problems(answer, document.text) }],
          };
        interface TreeNode {
          label: string;
          range: { start: Position; end: Position };
          children?: TreeNode[];
        }
        const lines = document.text.split("\n");
        const node = ({ label, at, children }: Piece): TreeNode => ({
          label,
          range: {
            start: { line: at[0] - 1, character: after(lines[at[0] - 1], at[1] - 1) },
            end: { line: at[2] - 1, character: after(lines[at[2] - 1], at[3]) },
          },
          ...(children && children.length > 0 ? { children: children.map(node) } : {}),
        });
        return {
          status: "ok",
          items: (answer.tree ?? []).map((piece) => ({ kind: TREE, data: node(piece) })),
        };
      },
    },
  };
}

interface Position {
  line: number;
  character: number;
}

serve(start());
