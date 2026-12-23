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
import type { Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { loadR, Missing, type Outcome, type R, runner } from "./engine.ts";
import { diagnostics, problems, stopped } from "./messages.ts";
import { scan } from "./scan.ts";

interface Config {
  outputs: OutputDecl[];
  /** The packages of the site's, each with those it needs. */
  packages: Record<string, string[]>;
  /** What R's own device draws on, in points. */
  page: { width: number; height: number };
}

type Stream = "stdout" | "stderr";

/** A piece of R's tree (editor.R): places from 1, both ends included. */
interface Piece {
  label: string;
  at: [line: number, column: number, line2: number, column2: number];
  children?: Piece[];
}

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";
const TREE = "application/vnd.playground.tree+json";
const SVG = "image/svg+xml";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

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

const lineCount = (text: string) => text.split("\n").length - 1;

async function start() {
  const [config, { make, bundles, need }] = await Promise.all([
    fetch("config.json").then((r) => r.json() as Promise<Config>),
    loadR(),
  ]);
  // Fetched while R starts, and waited for by the first run: any program may draw.
  const graphics = need("graphics");
  graphics.catch(() => {});
  const run = await runner(make);
  let parser: Promise<R> | undefined;

  const { width, height } = config.page;
  const blank = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}pt" height="${height}pt" viewBox="0 0 ${width} ${height}"/>`;

  serve({
    name: "r",
    outputs: config.outputs,
    features: ["documentContext"],
    // They share one R, and a program waits for stacks of its own (`deeper`, engine.ts).
    inTurn: ["run"],
    produce: {
      run: async ({
        document,
        context,
        files,
        after,
        firstLine,
        emit,
        stdin,
        argv,
        signal,
        step,
      }) => {
        // The page's hidden code runs first; its lines are counted before the document's.
        const before = context
          .filter((c) => c.role === "prelude" || c.role === "setup")
          .map((c) => `${c.text.replace(/\n$/, "")}\n`)
          .join("");
        const program = before + document.text;
        const hidden = lineCount(before);
        const first = hidden + firstLine + 1;
        const last = hidden + lineCount(document.text) + 1 - (after ? lineCount(after) + 1 : 0);

        const named = scan([program, ...files.map((f) => f.text)].join("\n")).packages.flatMap(
          (name) => (Object.hasOwn(config.packages, name) ? (config.packages[name] ?? []) : []),
        );
        const wanted = [...new Set(named)].filter((name) => !bundles.has(name));
        if (wanted.length > 0) step(`loading ${wanted.join(", ")}`);
        await Promise.all([graphics, ...wanted.map(need)]);

        for (;;) {
          signal.throwIfAborted();
          let count = 0;
          let pending: { stream: Stream; text: string } | undefined;
          // The first 50 lines are sent at once, for a program that then never ends (the timeout) to
          // show them whole. The rest is sent at most every 40 ms: R writes each field of a table alone.
          let atOnce = 50;
          let flushed = 0;
          const flush = () => {
            if (pending === undefined) return;
            const { stream, text } = pending;
            for (const piece of pieces(text))
              emit([{ id: `item-${count++}`, kind: "text/x-ansi", data: { stream, text: piece } }]);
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
              ...(argv === undefined ? {} : { argv }),
              write(stream, text) {
                if (pending !== undefined && pending.stream !== stream) flush();
                pending = { stream, text: (pending?.text ?? "") + text };
                if (performance.now() - flushed > 40 || (text.endsWith("\n") && atOnce-- > 0))
                  flush();
              },
              plot(page, svg) {
                flush();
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
            const text = `R stopped: ${why}.\n`;
            return {
              status: "error",
              items: [{ kind: "text/x-ansi", data: { stream: "stderr", text } }],
            };
          }
          flush();

          const { status, reports, saved } = outcome;
          const items: Item[] = saved.map((data) => ({ kind: SVG, data }));
          if (status !== 0 && !reports.some((r) => r.kind === "error")) {
            const text = `The program exited with status ${status}.\n`;
            items.push({ kind: "text/x-ansi", data: { stream: "stderr", text } });
          }
          const data = diagnostics(reports, document.text, { before: hidden, first, last });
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
        const node = ({ label, at, children }: Piece): TreeNode => ({
          label,
          range: {
            start: { line: at[0] - 1, character: at[1] - 1 },
            end: { line: at[2] - 1, character: at[3] },
          },
          ...(children && children.length > 0 ? { children: children.map(node) } : {}),
        });
        return {
          status: "ok",
          items: (answer.tree ?? []).map((piece) => ({ kind: TREE, data: node(piece) })),
        };
      },
    },
  });
}

interface Position {
  line: number;
  character: number;
}

world.starting(start());
