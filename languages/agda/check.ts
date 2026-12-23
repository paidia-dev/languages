/**
 * The worker of the Agda package that serves the outputs: `run` type-checks the
 * module, `goals` shows a goal's type and context, `normalise` evaluates the
 * selected expression. The goals are the goals kind (the framework's D95): each
 * name in a type a tag, whose detail (`playground/inspect`) is its type in the
 * goal's context and why it is in scope, with where the module binds it. Agda
 * checks a module whole, so it does not step. Each loads the document in a fresh Agda
 * (./engine.ts) and drops it. A classic worker (a module worker made from a
 * blob: URL does not start in Chromium inside the frame's opaque origin): it
 * loads Agda in the background, and the messages that arrive meanwhile wait for
 * its listener (the framework's docs/protocol.md §3.1).
 *
 * A check cannot be interrupted; the host's timeout restarts the worker
 * (the framework's docs/protocol.md §4.4).
 */
import type { Diagnostic, InspectResult, Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import {
  contains,
  diagnosticsOf,
  goalDiagnostic,
  messageDiagnostic,
  range,
  stoppedDiagnostic,
} from "./convert.ts";
import { commands, HOME } from "./commands.ts";
import type { Run } from "./engine.ts";
import { GOALS_KIND, goalData, namesFor, tagName } from "./goals.ts";
import { type Agda, loadAgda, run } from "./load.ts";

const KINDS = ["text/plain", "application/vnd.playground.diagnostics+json"];

const OUTPUTS: OutputDecl[] = [
  { id: "run", title: "Check", triggers: ["run"], kinds: KINDS, timeoutMs: 120_000 },
  {
    id: "goals",
    title: "Goals",
    triggers: ["demand"],
    needs: "position",
    kinds: [GOALS_KIND, ...KINDS],
    timeoutMs: 120_000,
  },
  {
    id: "normalise",
    title: "Normal form",
    triggers: ["demand"],
    needs: "selection",
    kinds: KINDS,
    timeoutMs: 120_000,
  },
];

/** Goals asked for at most, by number: Agda numbers them from 0 and there is no command to ask how many. */
const MOST_GOALS = 20;

const text = (data: string): Item => ({ kind: "text/plain", data });
const diagnostics = (data: Diagnostic[]): Item => ({
  kind: "application/vnd.playground.diagnostics+json",
  data,
});

/** Agda stopped without a load's answer: the program crashed or printed nothing. */
function failed(r: Run): { status: "error"; items: Item[] } | undefined {
  if (r.responses[0] !== undefined && r.crash === undefined) return undefined;
  const log = r.log.filter((l) => !/nonblocking|might not behave/.test(l)).join("\n");
  return {
    status: "error",
    items: [diagnostics([stoppedDiagnostic(r.crash ?? (log || "no answer"))])],
  };
}

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** A goal's item id holds its number: `goal-<id>`. */
const goalItem = (id: number) => `goal-${id}`;

/** A fenced block of Markdown that holds `text` whatever its backticks. */
function fenced(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}\n${text}\n${fence}`;
}

function start(agda: Agda) {
  serve({
    name: "agda",
    version: "2.9.0",
    outputs: OUTPUTS,
    produce: {
      run: async ({ document }) => {
        const r = await run(agda, document.text, (f) => [commands.load(f)]);
        const crashed = failed(r);
        if (crashed) return crashed;
        const load = r.responses[0];
        const errors =
          (load?.messages.filter((m) => m.severity === "error").length ?? 0) +
          (load?.invisibleGoals.length ?? 0);
        const goals = load?.goals ?? [];
        const items: Item[] = [];
        if (errors === 0) {
          const lines = [
            `Checked ${r.module}: ${goals.length === 0 ? "no goals" : plural(goals.length, "goal")}.`,
            ...goals.map((g) => `?${g.id} : ${g.type}`),
          ];
          items.push(text(`${lines.join("\n")}\n`));
        }
        const shown = diagnosticsOf(document.text, load);
        if (shown.length > 0) items.push(diagnostics(shown));
        return { status: errors === 0 ? "ok" : "error", items };
      },

      goals: async ({ document, range }) => {
        const position = range?.start ?? { line: 0, character: 0 };
        const r = await run(agda, document.text, (f) => [
          commands.load(f),
          ...Array.from({ length: MOST_GOALS }, (_, id) => commands.goalContext(f, id)),
        ]);
        const crashed = failed(r);
        if (crashed) return crashed;
        const load = r.responses[0];
        const errors = load?.messages.filter((m) => m.severity === "error") ?? [];
        if (errors.length > 0)
          return {
            status: "error",
            items: [diagnostics(errors.map((m) => messageDiagnostic(document.text, m)))],
          };
        const goals = load?.goals ?? [];
        const contexts = new Map(
          r.responses
            .slice(1)
            .flatMap((x) => (x.context ? [[x.context.id, x.context] as const] : [])),
        );
        if (goals.length === 0)
          return { status: "ok", items: [text("No goals. Write `?` where a term is missing.\n")] };
        // The goal under the cursor, or else every goal.
        const here = goals.filter((g) => contains(document.text, g.range, position));
        const shown = here.length > 0 ? here : goals;
        const items = shown.flatMap((g): Item[] => {
          const context = contexts.get(g.id);
          const title = `?${g.id} at line ${g.range.line}`;
          const have = context?.have === undefined ? "" : `\nHave: ${context.have}`;
          const { data, left } = goalData(g.type, context);
          return [
            text(`${title}${have}\n`),
            { id: goalItem(g.id), kind: GOALS_KIND, data },
            ...(left ? [text(left)] : []),
          ];
        });
        return {
          status: "ok",
          items: [...items, diagnostics(goals.map((g) => goalDiagnostic(document.text, g)))],
        };
      },

      normalise: async ({ document, range }) => {
        const lines = document.text.split("\n");
        const selected = range
          ? lines
              .slice(range.start.line, range.end.line + 1)
              .map((l, i, all) =>
                l.slice(
                  i === 0 ? range.start.character : 0,
                  i === all.length - 1 ? range.end.character : undefined,
                ),
              )
              .join("\n")
              .trim()
          : "";
        if (selected === "")
          return { status: "ok", items: [text("Select an expression to normalise.\n")] };
        // The kit selects the whole document; a module is no expression.
        const expression = selected.replace(/\s+/g, " ");
        const r = await run(agda, document.text, (f) => [
          commands.load(f),
          commands.compute(f, expression),
        ]);
        const crashed = failed(r);
        if (crashed) return crashed;
        const errors = r.responses[0]?.messages.filter((m) => m.severity === "error") ?? [];
        if (errors.length > 0)
          return {
            status: "error",
            items: [diagnostics(errors.map((m) => messageDiagnostic(document.text, m)))],
          };
        const answer = r.responses[1];
        if (answer?.normal !== undefined)
          return { status: "ok", items: [text(`${answer.normal}\n`)] };
        const why = answer?.messages[0]?.text ?? "Agda gave no answer";
        return { status: "error", items: [text(`${why}\n`)] };
      },
    },

    // A name in a goal: its type in the goal's context and why it is in scope. An operator's
    // part (`+` of `n + m`) is asked as the operator (`_+_`, `+_`, `_+`) when the part alone is
    // not in scope.
    inspect: async ({ document, item, tag }): Promise<InspectResult | null> => {
      const goal = /^goal-(\d+)$/.exec(item);
      const name = tagName(tag);
      if (!goal || name === undefined) return null;
      const id = Number(goal[1]);
      const asked = namesFor(name);
      const r = await run(agda, document.text, (f) => [
        commands.load(f),
        ...asked.flatMap((n) => [commands.inferIn(f, id, n), commands.whyInScope(f, id, n)]),
      ]);
      if (failed(r)) return null;
      for (const [i, n] of asked.entries()) {
        const type = r.responses[1 + 2 * i]?.inferred;
        const why = r.responses[2 + 2 * i]?.whyInScope;
        if (type === undefined || why === undefined) continue;
        // Where the module binds it: `<file>:<line>.<column>-<column>`, or across lines.
        const place = why.indexOf(`${r.file}:`);
        const at =
          place < 0
            ? null
            : /^(\d+)\.(\d+)-(?:(\d+)\.)?(\d+)/.exec(why.slice(place + r.file.length + 1));
        const shown = why.replaceAll(`${HOME}/`, "");
        const contents = `${fenced(`${n} : ${type}`)}\n\n${fenced(shown)}`;
        if (!at) return { contents };
        const line = Number(at[1]);
        const definition = range(document.text, {
          line,
          column: Number(at[2]),
          endLine: at[3] === undefined ? line : Number(at[3]),
          endColumn: Number(at[4]),
        });
        return { contents, definition };
      }
      return null;
    },
  });
}

void loadAgda().then(start);
