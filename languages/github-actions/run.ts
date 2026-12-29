/**
 * The outputs of the package `github-actions`, for a workflow that runs nowhere: its jobs as a graph, when it
 * starts, and the values of its expressions that are known before a run. GitHub's parser reads the workflow and
 * names every place, its schema has the words for the events, and its evaluator computes.
 */
import {
  convertWorkflowTemplate,
  isMapping,
  isSequence,
  isString,
  type MappingToken,
  NoOperationTraceWriter,
  parseWorkflow,
} from "@actions/workflow-parser";
import { falsy } from "@actions/expressions/result";
import { ErrorPolicy } from "@actions/workflow-parser/model/convert";
import { getCronDescription } from "@actions/workflow-parser/model/converter/cron";
import type {
  WorkflowJob,
  WorkflowTemplate,
} from "@actions/workflow-parser/model/workflow-template";

import { TemplateToken } from "@actions/workflow-parser/templates/tokens/template-token";
import type { TokenRange } from "@actions/workflow-parser/templates/tokens/token-range";
import type { Item, Range } from "@paidia/protocol";
import { type Diagnostic, type ProduceContext, serve } from "@paidia/worker";
import { count, note } from "../show.ts";
import { type Contexts, evaluate, expressionsOf, shown, Unknown, variables } from "./known.ts";
import { type Args, type Moment, momentOf } from "./moment.ts";

declare const __VERSION__: string;

interface Workflow {
  root: MappingToken;
  template: WorkflowTemplate;
  moment: Moment;
  /** Whether GitHub would refuse it. */
  faulty: boolean;
}

/** GitHub counts lines and columns from 1. */
const rangeOf = (range: TokenRange | undefined): Range | undefined =>
  range && {
    start: { line: range.start.line - 1, character: range.start.column - 1 },
    end: { line: range.end.line - 1, character: range.end.column - 1 },
  };
const linked = (token: TemplateToken | undefined) => {
  const range = rangeOf(token?.range);
  return range ? { range } : {};
};

/** The first sentence of the schema's words for an event. */
const sentence = (words = "") => words.split(/(?<=\.)\s/)[0]?.replaceAll("`", "") ?? "";

/**
 * One output: `make` its items from the workflow, as far as that can be read. What GitHub's parser finds wrong
 * stands after them.
 */
const output =
  (make: (workflow: Workflow) => Item[]) =>
  async ({ document, args }: ProduceContext) => {
    const file = { name: "workflow.yml", content: document.text };
    const { context, value: root } = parseWorkflow(file, new NoOperationTraceWriter());
    const items: Item[] = [];
    if (root && isMapping(root)) {
      const options = { errorPolicy: ErrorPolicy.TryConversion };
      const template = await convertWorkflowTemplate(context, root, undefined, options);
      const name = root.find("name");
      const moment = momentOf(
        template.events ?? {},
        name && isString(name) ? name.value : undefined,
        (args ?? {}) as Args,
      );
      const faulty = context.errors.count > 0;
      items.push(...make({ root, template, moment, faulty }));
    }
    const faults = context.errors.getErrors().map(
      ({ rawMessage, range }): Diagnostic => ({
        severity: 1,
        // The YAML parser repeats the place and the lines around it.
        message: rawMessage.split(/ at line \d+, column \d+:/)[0] ?? rawMessage,
        range: rangeOf(range) ?? {
          start: { line: 0, character: 0 },
          end: { line: 0, character: 1 },
        },
      }),
    );
    if (faults.length > 0)
      items.push({ kind: "application/vnd.playground.diagnostics+json", data: faults });
    return { status: faults.length > 0 ? ("error" as const) : ("ok" as const), items };
  };

/** What becomes of a job if all that starts succeeds: `why` it is not known, or that it is `skipped`. */
type Fate = "runs" | "skipped" | { why: string };

/** The fate of each job, by its `if` and by the jobs that it waits for. */
function fates(jobs: WorkflowJob[], contexts: Contexts): Map<string, Fate> {
  const known = new Map<string, Fate>();
  const fate = (job: WorkflowJob): Fate => {
    const id = job.id.value;
    const before = known.get(id);
    if (before) return before;
    // Of a circle of jobs, which GitHub refuses.
    known.set(id, { why: "a circle" });
    const needs = jobs.filter((other) => job.needs?.some((need) => need.value === other.id.value));
    const success = () => {
      const waits = needs.map((need) => ({ need, fate: fate(need) }));
      if (waits.some((w) => w.fate === "skipped")) return false;
      const open = waits.find((w) => w.fate !== "runs");
      if (open) throw new Unknown(open.need.id.value);
      return true;
    };
    let result: Fate;
    try {
      const value = evaluate(job.if.expression, job.if, contexts, success);
      result = falsy(value) ? "skipped" : "runs";
    } catch (error) {
      result = { why: (error as Error).message };
    }
    known.set(id, result);
    return result;
  };
  for (const job of jobs) fate(job);
  return known;
}

/** What a job is, in lines under its name. */
function label(job: WorkflowJob, fate: Fate | undefined): string {
  const lines = [job.id.value];
  if (job.type === "job") {
    const on = job["runs-on"];
    if (on) lines.push(`on ${isSequence(on) ? [...on].join(", ") : on.toString()}`);
    lines.push(count(job.steps.length, "step"));
  } else lines.push(job.ref.value);
  const matrix = job.strategy && isMapping(job.strategy) ? job.strategy.find("matrix") : undefined;
  if (matrix) {
    const keys = isMapping(matrix) ? [...matrix].map(({ key }) => key.toString()) : [];
    const axes = keys.filter((key) => key !== "include" && key !== "exclude");
    lines.push(axes.length > 0 ? `once for each ${axes.join(", ")}` : "once for each of a list");
  }
  if (fate === "skipped") lines.push("skipped");
  else if (typeof fate === "object") lines.push(`depends on ${fate.why}`);
  return lines.join("\n");
}

/** How many jobs GitHub starts, as a sentence. */
function outcome({ moment, faulty }: Workflow, state: Map<string, Fate>): string {
  if (faulty) return "GitHub refuses this workflow until its mistakes are mended.";
  if (moment.not) return moment.not;
  const all = state.size;
  const jobsThat = (fate: Fate) => [...state.values()].filter((f) => f === fate).length;
  const [runs, skipped] = [jobsThat("runs"), jobsThat("skipped")];
  const open = all - runs - skipped;
  const every = ["", "the job", "both jobs"][all] ?? `all ${all} jobs`;
  const some = all === 1 ? "no job" : `${runs} of ${all} jobs`;
  return [
    `For ${moment.words}, GitHub starts ${runs === all ? every : some}`,
    open > 0 ? `; the run decides about ${open} more.` : ".",
    ...moment.filters.map((filter) => ` This filter has to let it through: ${filter}.`),
  ].join("");
}

const jobs = output((workflow) => {
  const { template, moment, faulty } = workflow;
  const all = template.jobs ?? [];
  if (all.length === 0) return [];
  const state = fates(all, moment.contexts);
  const starts = !moment.not;
  const nodes = all.map((job) => {
    const fate = starts && !faulty ? state.get(job.id.value) : undefined;
    const kind = fate === "skipped" ? { kind: "skipped" } : {};
    return { id: job.id.value, label: label(job, fate), ...kind, ...linked(job.id) };
  });
  const start = `on ${moment.event}`;
  const edges = all.flatMap((job) => {
    const needs = (job.needs ?? []).filter(({ value }) => nodes.some(({ id }) => id === value));
    if (needs.length > 0) return needs.map(({ value }) => ({ from: value, to: job.id.value }));
    return starts && !job.needs?.length ? [{ from: start, to: job.id.value }] : [];
  });
  const event = starts ? [{ id: start, label: start, kind: "event" }] : [];
  return [
    {
      kind: "application/vnd.playground.graph+json",
      data: { nodes: [...event, ...nodes], edges, layout: "layered" },
    },
    note(`${outcome(workflow, state)}\nNothing runs here.`),
  ];
});

/** `branches: main, dev`, `inputs: level`. */
const filterOf = ([name, value]: [string, unknown]) =>
  `${name}: ${(Array.isArray(value) ? value : Object.keys(value as object)).join(", ")}`;

const triggers = output(({ root, template }) => {
  const on = root.find("on");
  const { events } = template;
  if (!on || !events) return [];
  const rows: { cells: string[]; at: TemplateToken }[] = [];
  const row = (at: TemplateToken, ...cells: string[]) => rows.push({ cells, at });
  const event = (key: TemplateToken) => {
    const config = events[key.toString()] ?? {};
    const filters = Object.entries(config).filter(([, value]) => typeof value === "object");
    row(key, key.toString(), sentence(key.description), filters.map(filterOf).join("; "));
  };
  if (isMapping(on))
    for (const { key, value } of on)
      if (key.toString() === "schedule" && isSequence(value))
        for (const time of value) {
          const cron = isMapping(time) ? time.find("cron")?.toString() : undefined;
          const zone = (isMapping(time) && time.find("timezone")?.toString()) || "UTC";
          if (cron) row(time, "schedule", getCronDescription(cron) ?? "", `${cron}, ${zone}`);
        }
      else event(key);
  else for (const key of isSequence(on) ? on : [on]) if (key.toString()) event(key);
  const table = {
    columns: ["Event", "When", "Details"],
    rows: rows.map(({ cells }) => cells),
    ranges: rows.map(({ at }) => rangeOf(at.range) ?? null),
  };
  return [{ kind: "application/vnd.playground.table+json", data: table }];
});

const expressions = output(({ root, moment }) => {
  const rows: (string | null)[][] = [];
  const ranges: (Range | null)[] = [];
  // Without the keys.
  for (const [, token, , around] of TemplateToken.traverse(root, true))
    for (const { expression, range } of expressionsOf(token)) {
      const contexts = { ...moment.contexts, env: variables(around, moment.contexts) };
      try {
        const value = shown(evaluate(expression, token, contexts, () => true));
        rows.push([value, expression.trim(), ""]);
      } catch (error) {
        rows.push([null, expression.trim(), (error as Error).message]);
      }
      ranges.push(rangeOf(range) ?? null);
    }
  if (rows.length === 0) return [note("There is no expression yet.")];
  // The value first: a narrow page shows the beginning of a table.
  const columns = ["Value", "Expression", "Depends on"];
  const table = { columns, rows, ranges, null: "known in the run" };
  return [
    note(`For ${moment.words}, if every step before succeeds:`),
    { kind: "application/vnd.playground.table+json", data: table },
  ];
});

serve({
  name: "github-actions",
  version: __VERSION__,
  sideBySide: ["jobs", "triggers", "expressions"],
  produce: { jobs, triggers, expressions },
});
