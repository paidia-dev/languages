/**
 * The run worker of the Prolog package: serves the `run` output with a fresh
 * SWI-Prolog (swipl.ts). It consults the document, which runs its directives
 * as SWI-Prolog does and prints what they write, then answers each query the
 * document states as `?- Goal.` (and a `:- initialization(main, main).` goal),
 * in order: the query echoed as code, what the goal printed, and its answers
 * as a table, one column per variable and one row per answer, or `true.` and
 * `false.`.
 *
 * The status is `error` if loading or a query raised an error, or the program
 * called `halt` with a status other than 0. A query is stopped after 300
 * million inferences, and after the first 100 answers.
 *
 * `check` consults the document and runs the page's tests, by library(plunit) (docs/plan.md L67).
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { Checks, Report, testsOf } from "../checks.ts";
import { fromNote, type Note } from "./notes.ts";
import { between, fromOffset, type Range, splitLines } from "./positions.ts";
import RUNNER from "./runner.pl?raw";
import { siteLibraries } from "./site.ts";
import { boot, fresh, Halted } from "./swipl.ts";

const MAX_ANSWERS = 100;
const INFERENCES = 300_000_000;
const PROOF_INFERENCES = 20_000_000;
const million = (n: number) => `${n / 1_000_000} million`;

interface Config {
  outputs: OutputDecl[];
}

interface Loaded {
  errors: number;
  notes: Note[];
  queries: {
    n: number;
    main: boolean;
    file: string;
    text: string;
    from: number;
    to: number;
  }[];
}

interface Solved {
  status: "true" | "false" | "error" | "limit";
  vars: string[];
  rows?: string[][];
  residuals?: string[];
  more: boolean;
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

const MAIN = "/work/main.pl";
const TESTS = "tests.pl";
const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

/**
 * The files of a run: hidden and visible context files first, then the
 * document. Messages name it `main.pl`, whatever the page calls the document.
 */
function program(document: { text: string }, context: { role: string; text: string }[]) {
  const files: Record<string, string> = {};
  const order: string[] = [];
  context
    .filter((c) => c.role === "prelude" || c.role === "setup")
    .forEach((c, i) => {
      const path = `/work/part${i}.pl`;
      files[path] = c.text;
      order.push(path);
    });
  files[MAIN] = document.text;
  order.push(MAIN);
  return { files, order };
}

/** The document range of a query: from its first character to its final `.`. */
function queryRange(lines: string[], query: { from: number; to: number }): Range {
  return { start: fromOffset(lines, query.from), end: fromOffset(lines, query.to) };
}

interface ProofNode {
  label: string;
  kind: string;
  line: number;
  children: ProofNode[];
}

/** The proof of the query at the cursor: the clauses that prove its first answer. */
async function prove(
  document: { text: string },
  context: { role: string; text: string }[],
  at: { line: number } | undefined,
): Promise<{ status: Status; items: Item[] }> {
  const { files, order } = program(document, context);
  const prolog = await fresh(files, { write: () => {} });
  const loaded = prolog.call("load", "check", order) as Loaded;
  const lines = splitLines(document.text);
  const span = (q: Loaded["queries"][number]) => queryRange(lines, q);
  const own = loaded.queries.filter((q) => q.file === "main.pl" && !q.main);
  const text = (data: string): { status: Status; items: Item[] } => ({
    status: "ok",
    items: [{ kind: "text/plain", data }],
  });
  if (own.length === 0) return text("The document has no query (?- Goal.) to prove.\n");
  // The query the cursor is in, else the nearest one above it, else the first.
  const line = at?.line ?? 0;
  const query =
    own.find((q) => span(q).start.line <= line && line <= span(q).end.line) ??
    own.filter((q) => span(q).end.line < line).at(-1) ??
    own[0];
  if (!query) return text("The document has no query (?- Goal.) to prove.\n");
  const answer = prolog.call("proof", query.n, PROOF_INFERENCES) as {
    status: "true" | "false" | "large" | "limit" | "error";
    tree?: ProofNode;
  };
  prolog.flush();
  const source = span(query);
  if (answer.status === "false")
    return text("The query has no answer, so there is nothing to prove.\n");
  if (answer.status === "large") return text("The proof has more than 300 steps or 40 levels.\n");
  if (answer.status === "limit")
    return text(`Stopped after ${million(PROOF_INFERENCES)} inferences.\n`);
  if (answer.status === "error" || !answer.tree) return { status: "error", items: [] };
  const convert = (node: ProofNode, root: boolean): Record<string, unknown> => ({
    label: node.label,
    kind: node.kind,
    // A step stands for the clause it used; the root, for the query.
    ...(root
      ? { range: source }
      : node.line >= 0
        ? {
            range: {
              start: { line: node.line, character: 0 },
              end: { line: node.line, character: (lines[node.line] ?? "").length },
            },
          }
        : {}),
    ...(node.children.length > 0
      ? { children: node.children.map((child) => convert(child, false)) }
      : {}),
  });
  return {
    status: "ok",
    items: [
      {
        kind: "application/vnd.playground.tree+json",
        data: convert(answer.tree, true),
        source,
      },
    ],
  };
}

type Status = "ok" | "error";

function start(config: Config) {
  serve({
    name: "swipl",
    outputs: config.outputs,
    produce: {
      proof: ({ document, context, range: at }) => prove(document, context, at?.start),
      check: async (asked) => {
        const { document, context } = asked;
        const tests = testsOf(context);
        if (tests === undefined) return "ok";
        const checks = new Checks(asked);
        const report = new Report(checks);
        /** The tests are at fault, not the reader's code. */
        const wrong = (message: string) => {
          checks.add({ name: TESTS, ok: false, message });
          return "error" as const;
        };
        const { files, order } = program(document, context);
        const path = `/work/${TESTS}`;
        try {
          const prolog = await fresh(
            { ...files, [path]: tests },
            // What the program prints is not shown.
            { write: () => {}, report: (text) => report.write(text) },
          );
          const errors = (loading: string[]) =>
            (prolog.call("load", "test", loading) as Loaded).notes.filter(
              (note) => note.severity === "error",
            );
          const own = errors(order);
          const lines = splitLines(document.text);
          const data = own
            .filter((note) => note.file === "main.pl")
            .flatMap((note) => fromNote(lines, note));
          if (data.length > 0) return { status: "error", items: [{ kind: DIAGNOSTICS, data }] };
          const [mistake] = [...own, ...errors([path])];
          if (mistake) {
            const said = mistake.message.replace(/^\w+\.pl:\d+:(?:\d+:)?\s*/, "");
            if (mistake.file !== TESTS) return wrong(said);
            return wrong(`line ${fromOffset(splitLines(tests), mistake.from).line + 1}: ${said}`);
          }
          prolog.call("tests", path);
        } catch (error) {
          if (!(error instanceof Halted)) throw error;
          const why = `the program ended here: halt(${error.status})`;
          return report.stop(why) ? "error" : wrong(why);
        }
        return checks.close(TESTS);
      },
      run: async ({ document, context, emit, print, stdin, argv }) => {
        const { files, order } = program(document, context);
        let failed = false;

        try {
          const prolog = await fresh(files, { write: print }, { stdin, argv });
          const loaded = prolog.call("load", "run", order) as Loaded;
          if (loaded.errors > 0) failed = true;
          prolog.flush();

          const lines = splitLines(document.text);
          for (const query of loaded.queries) {
            // A query of the document stands for its text; one of a context file has none.
            const own = query.file === "main.pl";
            const source = own ? queryRange(lines, query) : undefined;
            const at = source ? { source } : {};
            // The echo comes first: the query's own output follows it.
            if (!query.main)
              emit([
                {
                  kind: "application/vnd.playground.code+json",
                  data: { language: "prolog", text: source ? between(lines, source) : query.text },
                  ...at,
                },
              ]);
            const solved = prolog.call("solve", query.n, MAX_ANSWERS, INFERENCES) as Solved;
            prolog.flush();
            if (solved.status !== "true" && solved.status !== "false") failed = true;
            if (solved.status === "limit")
              print(
                "stderr",
                `Stopped after ${million(INFERENCES)} inferences: the query may not terminate.\n`,
              );
            if (solved.status === "error" || solved.status === "limit") continue;
            if (solved.status === "false") {
              emit([{ kind: "text/plain", data: "false.\n", ...at }]);
            } else {
              const rows = solved.rows ?? [];
              const residuals = solved.residuals ?? [];
              // A variable the answers leave unbound has nothing to show.
              const shown = solved.vars
                .map((_, column) => column)
                .filter((column) => rows.some((row) => row[column] !== solved.vars[column]));
              const constrained = residuals.some((r) => r !== "");
              if (shown.length === 0 && !constrained) {
                if (!query.main) emit([{ kind: "text/plain", data: "true.\n", ...at }]);
              } else {
                const columns = shown.map((column) => solved.vars[column] as string);
                const items: Item[] = [
                  {
                    kind: "application/vnd.playground.table+json",
                    data: {
                      columns: constrained ? [...columns, "constraints"] : columns,
                      rows: rows.map((row, i) => {
                        const cells = shown.map((column) => row[column] as string);
                        return constrained ? [...cells, residuals[i] ?? ""] : cells;
                      }),
                    },
                    ...at,
                  },
                ];
                if (solved.more)
                  items.push({
                    kind: "text/plain",
                    data: `More answers exist; the first ${MAX_ANSWERS} are shown.\n`,
                    ...at,
                  });
                emit(items);
              }
            }
          }
        } catch (error) {
          if (!(error instanceof Halted)) throw error;
          if (error.status !== 0) {
            failed = true;
            print("stderr", `% halt(${error.status})\n`);
          }
        }
        return failed ? "error" : "ok";
      },
    },
  });
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<Config>)
    .then(start),
);
world.starting(boot(RUNNER, siteLibraries()));
