/**
 * The run worker of the Elpi package: serves `run` with an Elpi of its own for each run
 * (./engine.ts). It compiles the document, runs its `main` if it has one, as `elpi -test` does
 * (with the reader's arguments as a list of strings, as `elpi -exec main -- ARGS`), and then
 * answers each query, a comment `% ?- goal.`, as Elpi's REPL does: the query echoed, what it
 * printed, and its answers as a table with a column for each variable, or `true.` and `false.`.
 * A `halt` ends the run, and a line says so.
 *
 * Nothing can interrupt Elpi from outside: a program that never ends is the host's timeout,
 * which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { Item, KnownKind, Range } from "@paidia/protocol";
import { type ProduceContext, serve, type Server } from "@paidia/worker";
import { withoutInput } from "../ended.ts";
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
import { hasMain, isHalt, placed, type Query, queriesOf, reason } from "./program.ts";

const CODE_KIND = "application/vnd.playground.code+json" satisfies KnownKind;
const TABLE_KIND = "application/vnd.playground.table+json" satisfies KnownKind;
const DIAGNOSTICS_KIND = "application/vnd.playground.diagnostics+json" satisfies KnownKind;

/** The most answers of a query that are looked for. */
const MAX_ANSWERS = 100;
/** A value or a message longer than this is cut, and ends with `…`. */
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
  if (!loc) return problem(text.range(0, 0), message, severity);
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
  if (!loc) return problem(text.range(query.start, query.end), message, severity);
  const said = placed(message, QUERY, loc.line);
  const start = place(loc.start);
  return problem(text.range(start, Math.max(place(loc.stop), start + 1)), said, severity);
}

const text = (data: string): Item => ({ kind: "text/plain", data });

const cut = (value: string) => (value.length > MAX_CELL ? `${value.slice(0, MAX_CELL)}…` : value);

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
  let count = 0;
  /** How a goal ended, as Elpi's command says it. The `id` keeps it apart from what was printed. */
  const say = (stream: "stdout" | "stderr", text: string) =>
    ctx.emit([{ kind: "text/x-ansi", id: `end-${++count}`, data: { stream, text: `${text}\n` } }]);
  elpi.open({
    files: new Map(ctx.document.files.map(({ name, text }) => [name, text])),
    stdin: ctx.stdin ?? "",
    atEnd: withoutInput(ctx),
    print: ctx.print,
  });
  const problems = (data: Problem[]) => [{ kind: DIAGNOSTICS_KIND, data }];
  const wrong = (found: Problem[]) => ({ status: "error" as const, items: problems(found) });

  const { program, faults, warnings } = elpi.compile(ctx.document.text);
  const warned = warnings.map((w) => inProgram(document, w, 2));
  if (!program) return wrong([...faults.map((f) => inProgram(document, f)), ...warned]);
  if (warned.length > 0) ctx.emit(problems(warned));

  let failed = false;
  let halted = false;
  /** Runs a query to its end; what stops it goes to stderr. */
  const solve = (query: Parameters<Elpi["solve"]>[0], next: (outcome: Outcome) => boolean) => {
    try {
      elpi.solve(query, next);
    } catch (error) {
      elpi.flush();
      halted = isHalt(error);
      if (halted) return;
      failed = true;
      say("stderr", `Error: ${cut(reason(error))}`);
    } finally {
      elpi.flush();
    }
  };

  // Elpi knows the name main in every program: only the text tells whether it has one.
  const texts = [ctx.document.text, ...ctx.document.files.map((f) => f.text)];
  const main = texts.some(hasMain) ? mainOf(elpi, program, ctx.argv ?? []) : undefined;
  if (main) {
    if (main.error) return wrong([inQuery(document, nowhere(document), main.error)]);
    if (main.query)
      solve(main.query, (outcome) => {
        elpi.flush();
        if (outcome.outcome === "failure") {
          failed = true;
          say("stderr", "Failure: main has no solution.");
        } else if (outcome.constraints.trim())
          say("stdout", `Constraints left:\n${cut(outcome.constraints.trim())}`);
        return false;
      });
  }

  const from = document.offset({ line: ctx.document.firstLine, character: 0 });
  const queries = queriesOf(ctx.document.text, from);
  if (!main && queries.length === 0)
    ctx.emit([text("There is no main and no query to run. A query is a comment: % ?- goal.\n")]);
  for (const [n, query] of queries.entries()) {
    if (halted) break;
    const source = document.range(query.start, query.end);
    ctx.step(`query ${n + 1} of ${queries.length}`);
    ctx.emit([{ kind: CODE_KIND, data: { language: "elpi", text: query.goal }, source }]);
    const asked = elpi.query(program, query.goal, QUERY);
    const found = asked.warnings.map((w) => inQuery(document, query, w, 2));
    if (asked.error) found.push(inQuery(document, query, asked.error));
    if (found.length > 0) ctx.emit(problems(found));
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
        show();
      }
      return rows.length < MAX_ANSWERS;
    });
    show();
    if (rows.length === 0 && ended) ctx.emit([{ ...text("false.\n"), source }]);
    if (rows.length === MAX_ANSWERS)
      ctx.emit([{ ...text(`The first ${MAX_ANSWERS} answers: there may be more.\n`), source }]);
  }
  if (halted) ctx.emit([text("halt ended the run.\n")]);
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
        return cells.map(cut);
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

const server: Server = {
  name: "elpi",
  version: "0.1.0",
  sideBySide: ["run"],
  produce: { run },
};
serve(prepare().then(() => server));
