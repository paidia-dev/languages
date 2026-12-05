/**
 * The worker of the Agda package that serves the outputs: `run` type-checks the
 * module, `goals` shows a goal's type and context, `normalise` evaluates the
 * selected expression. Each loads the document in a fresh Agda
 * (./engine.ts) and drops it. A classic worker (a module worker made from a
 * blob: URL does not start in Chromium inside the frame's opaque origin): it
 * loads Agda in the background, and the messages that arrive meanwhile wait for
 * its listener (the framework's docs/protocol.md §3.1).
 *
 * A check cannot be interrupted; the host's timeout restarts the worker
 * (the framework's docs/protocol.md §4.4).
 */
import type { Diagnostic, Item, OutputDecl } from "@code-playgrounds/protocol";
import { serve } from "@code-playgrounds/worker";
import {
  contains,
  diagnosticsOf,
  goalDiagnostic,
  messageDiagnostic,
  showContext,
  stoppedDiagnostic,
} from "./convert.ts";
import { commands } from "./commands.ts";
import type { Run } from "./engine.ts";
import { type Agda, loadAgda, run } from "./load.ts";

const KINDS = ["text/plain", "application/vnd.playground.diagnostics+json"];

const OUTPUTS: OutputDecl[] = [
  { id: "run", title: "Check", triggers: ["run"], kinds: KINDS, timeoutMs: 120_000 },
  {
    id: "goals",
    title: "Goals",
    triggers: ["demand"],
    needs: "position",
    kinds: KINDS,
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

function start(agda: Agda) {
  serve({
    name: "agda",
    version: "2.8.0",
    outputs: OUTPUTS,
    produce: {
      run: ({ document }) => {
        const r = run(agda, document.text, (f) => [commands.load(f)]);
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

      goals: ({ document, range }) => {
        const position = range?.start ?? { line: 0, character: 0 };
        const r = run(agda, document.text, (f) => [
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
        const blocks = shown.map((g) => {
          const context = contexts.get(g.id);
          const title = `?${g.id} at line ${g.range.line}`;
          return `${title}\n${context ? showContext(context) : `Goal: ${g.type}`}`;
        });
        return {
          status: "ok",
          items: [
            text(`${blocks.join("\n\n")}\n`),
            diagnostics(goals.map((g) => goalDiagnostic(document.text, g))),
          ],
        };
      },

      normalise: ({ document, range }) => {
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
        const r = run(agda, document.text, (f) => [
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
  });
}

void loadAgda().then(start);
