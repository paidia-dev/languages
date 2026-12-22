/**
 * The run worker of the Elpi package: serves `run` with an Elpi of its own for each run
 * (./engine.ts). It compiles the document, runs its `main` if it has one, as `elpi -test` does
 * (with the reader's arguments as a list of strings, as `elpi -exec main -- ARGS`), and then
 * answers each query, a comment `% ?- goal.`, as Elpi's REPL does: the query echoed, what it
 * printed, and its answers as a table with a column for each variable, or `true.` and `false.`.
 *
 * Nothing can interrupt Elpi from outside: a program that never ends is the host's timeout,
 * which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { Item, KnownKind, Range } from "@paidia/protocol";
import { type ProduceContext, serve } from "@paidia/worker";
import { printer } from "../print.ts";
import { Text } from "../text.ts";
import {
  type Elpi,
  type Fault,
  fresh,
  MAIN,
  type Outcome,
  prepare,
  type Program,
} from "./engine.ts";
import { OUTPUTS } from "./outputs.ts";
import { hasMain, placed, type Query, queriesOf } from "./program.ts";

const CODE_KIND = "application/vnd.playground.code+json" satisfies KnownKind;
const TABLE_KIND = "application/vnd.playground.table+json" satisfies KnownKind;
const DIAGNOSTICS_KIND = "application/vnd.playground.diagnostics+json" satisfies KnownKind;

/** The most answers of a query that are looked for. */
const MAX_ANSWERS = 100;
/** A value longer than this is cut, and ends with `…`. */
const MAX_CELL = 10_000;
/** How often the answers found so far are shown, in ms. */
const SHOW = 200;

interface Problem {
  range: Range;
  severity: 1 | 2;
  message: string;
  source: string;
}

const problem = (range: Range, message: string, severity: 1 | 2 = 1): Problem => ({
  range,
  severity,
  message: message.trim(),
  source: "elpi",
});

/** The line of the document that takes a file in, for what is wrong in that file. */
function accumulates(text: Text, file: string): Range {
  const name = file.replace(/^.*\//, "").replace(/\.\w+$/, "");
  for (const m of text.text.matchAll(/^[ \t]*accumulate\b[^.\n]*/gm))
    if (m[0].includes(name)) return text.range(m.index, m.index + m[0].length);
  return text.range(0, 0);
}

/** A fault of the program: at its place, or at the `accumulate` of the file it is in. */
function inProgram(text: Text, { loc, message }: Fault, severity: 1 | 2 = 1): Problem {
  if (!loc) return problem(text.range(0, 0), plain(message), severity);
  const said = placed(message, loc.source, loc.line);
  if (loc.source !== MAIN)
    return problem(
      accumulates(text, loc.source),
      `${loc.source}, line ${loc.line}: ${said}`,
      severity,
    );
  const start = text.fromBytes(loc.start);
  return problem(text.range(start, Math.max(text.fromBytes(loc.stop), start + 1)), said, severity);
}

/** The name of a query's text in Elpi's places. */
const QUERY = "query";

/** A fault of a query: at its place in the comment. */
function inQuery(text: Text, query: Query, { loc, message }: Fault, severity: 1 | 2 = 1): Problem {
  if (loc && loc.source !== QUERY)
    return inProgram(text, { component: "", loc, message }, severity);
  const goal = new Text(query.goal);
  const place = (byte: number) => query.places[goal.fromBytes(byte)] ?? query.end;
  if (!loc) return problem(text.range(query.start, query.end), plain(message), severity);
  const said = placed(message, QUERY, loc.line);
  const start = place(loc.start);
  return problem(text.range(start, Math.max(place(loc.stop), start + 1)), said, severity);
}

/** What stopped a program, in plain words where Elpi's own would not be. */
function plain(message: string): string {
  if (/^caml_\w+ not implemented$|^(?:Type|Reference)Error\b/.test(message))
    return "The program asks for something of the operating system that a browser does not give.";
  if (message === "int_of_string") return "A text is no whole number, or the number is too large.";
  if (/call stack|too much recursion|stack.overflow/i.test(message))
    return "The program goes deeper than the browser's stack.";
  if (/out.of.memory|allocat/i.test(message))
    return "The program needs more memory than the browser gives.";
  return message;
}

const reason = (error: unknown) => plain(error instanceof Error ? error.message : String(error));

const text = (data: string): Item => ({ kind: "text/plain", data });

/** The strings of a list, as Elpi reads them. */
const strings = (values: readonly string[]) =>
  `[${values.map((v) => `"${v.replace(/["\\]/g, "\\$&")}"`).join(", ")}]`;

async function run(ctx: ProduceContext) {
  const elpi = await fresh();
  // Two runs may have waited for their instance: this one goes on to its end without a pause.
  if (ctx.signal.aborted) return "error" as const;
  try {
    return running(ctx, elpi);
  } finally {
    // The next one is loaded once this answer is on its way.
    setTimeout(() => void prepare().catch(() => {}));
  }
}

function running(ctx: ProduceContext, elpi: Elpi) {
  const document = new Text(ctx.document.text);
  const { print, flush } = printer(ctx.emit);
  elpi.open({
    files: new Map(ctx.files.map(({ name, text }) => [name, text])),
    stdin: ctx.stdin ?? "",
    print,
  });
  const wrong = (problems: Problem[]) => ({
    status: "error" as const,
    items: [{ kind: DIAGNOSTICS_KIND, data: problems }],
  });

  const { program, faults } = elpi.compile(ctx.document.text);
  if (!program) return wrong(faults.map((f) => inProgram(document, f)));

  let failed = false;
  /** Runs a query to its end; what stops it goes to stderr, as Elpi's command says it. */
  const solve = (query: Parameters<Elpi["solve"]>[0], next: (outcome: Outcome) => boolean) => {
    try {
      elpi.solve(query, next);
    } catch (error) {
      failed = true;
      elpi.flush();
      print("stderr", `Error: ${reason(error)}\n`);
    } finally {
      elpi.flush();
      flush();
    }
  };

  // Elpi knows the name main in every program: only the text tells whether it has one.
  const texts = [ctx.document.text, ...ctx.files.map((f) => f.text)];
  const main = texts.some(hasMain) ? mainOf(elpi, program, ctx.argv ?? []) : undefined;
  if (main) {
    if (main.error) return wrong([inQuery(document, nowhere(document), main.error)]);
    if (main.query)
      solve(main.query, (outcome) => {
        elpi.flush();
        if (outcome.outcome === "failure") {
          failed = true;
          print("stderr", "Failure: main has no solution.\n");
        } else if (outcome.constraints.trim())
          print("stdout", `Constraints left:\n${outcome.constraints.trim()}\n`);
        return false;
      });
  }

  const from = document.offset({ line: ctx.firstLine, character: 0 });
  const queries = queriesOf(ctx.document.text, from);
  if (!main && queries.length === 0)
    ctx.emit([text("The program has no main and no query. A query is a comment: % ?- goal.\n")]);
  for (const [n, query] of queries.entries()) {
    const source = document.range(query.start, query.end);
    ctx.step(`query ${n + 1} of ${queries.length}`);
    ctx.emit([{ kind: CODE_KIND, data: { language: "elpi", text: query.goal }, source }]);
    const asked = elpi.query(program, query.goal, QUERY);
    const problems = asked.warnings.map((w) => inQuery(document, query, w, 2));
    if (asked.error) problems.push(inQuery(document, query, asked.error));
    if (problems.length > 0) ctx.emit([{ kind: DIAGNOSTICS_KIND, data: problems }]);
    if (!asked.query) {
      failed = true;
      continue;
    }

    const rows: Extract<Outcome, { outcome: "success" }>[] = [];
    let ended = false;
    let shown = Number.NEGATIVE_INFINITY;
    let sent = 0;
    /** The answers found so far, in the place of those shown before. */
    const show = () => {
      if (rows.length === sent) return;
      sent = rows.length;
      shown = performance.now();
      ctx.emit([{ ...answers(rows), id: `answers-${n}`, op: "replace", source }]);
    };
    solve(asked.query, (outcome) => {
      if (outcome.outcome === "failure") {
        ended = true;
        return false;
      }
      rows.push(outcome);
      // The first at once: the search for the next one may have no end.
      if (performance.now() - shown > SHOW) {
        elpi.flush();
        flush();
        show();
      }
      return rows.length < MAX_ANSWERS;
    });
    show();
    if (rows.length === 0 && ended) ctx.emit([{ ...text("false.\n"), source }]);
    if (rows.length === MAX_ANSWERS)
      ctx.emit([{ ...text(`The first ${MAX_ANSWERS} answers: there may be more.\n`), source }]);
  }
  return failed ? ("error" as const) : ("ok" as const);
}

/** The answers of a query as a table, or `true.` when they say nothing more. */
function answers(rows: Extract<Outcome, { outcome: "success" }>[]): Item {
  // A name with % is Elpi's own, for a call written inside a term: {std.iota 3}.
  const names = Object.keys(rows[0]?.assignments ?? {}).filter((name) => !name.startsWith("%"));
  const constrained = rows.some((r) => r.constraints.trim() !== "");
  if (names.length === 0 && !constrained) return text("true.\n");
  return {
    kind: TABLE_KIND,
    data: {
      columns: constrained ? [...names, "constraints"] : names,
      rows: rows.map(({ assignments, constraints }) => {
        const cells = names.map((name) => assignments[name] ?? "");
        if (constrained) cells.push(constraints.trim());
        return cells.map((c) => (c.length > MAX_CELL ? `${c.slice(0, MAX_CELL)}…` : c));
      }),
    },
  };
}

/** The document as a whole, for a fault of the query `main`, which it does not hold. */
const nowhere = (document: Text): Query => ({
  goal: "",
  start: 0,
  end: Math.min(1, document.text.length),
  places: [0],
});

/** The query that runs the program: with its arguments if `main` takes them. */
function mainOf(elpi: Elpi, program: Program, argv: readonly string[]) {
  const bare = elpi.query(program, "main.", "main");
  if (bare.query) return bare;
  const listed = elpi.query(program, `main ${strings(argv)}.`, "main");
  return listed.query ? listed : bare;
}

(
  globalThis as unknown as { playground: { starting(promise: Promise<unknown>): void } }
).playground.starting(prepare());

serve({
  name: "elpi",
  version: "0.1.0",
  outputs: OUTPUTS,
  features: ["files"],
  produce: { run },
});
