/**
 * What the Rocq package's outputs show, from coq-lsp's answers: `run` from
 * the diagnostics of a checked document (the framework's docs/plan.md D29), `goals` from a
 * `proof/goals` answer. A host that shows the goals kind gets them as printer trees
 * (`pp_format: "Pp"`) flattened to text, each name of a term a tag whose detail
 * `playground/inspect` gives (the framework's D95); any other host gets them printed as
 * strings (`pp_format: "Str"`).
 */
import {
  type KnownKind,
  MAX_GOAL_NAME_LENGTH,
  MAX_GOALS,
  MAX_HYPOTHESES,
  MAX_HYPOTHESIS_NAME_LENGTH,
  MAX_HYPOTHESIS_NAMES,
  MAX_TAG_ID_LENGTH,
  MAX_TAGS,
} from "@paidia/protocol";
import { clip, MOST_RUN, within } from "../_remote/messages.ts";

/** The most of the messages below a proof's goals, in bytes of JSON. */
const MOST_NOTES = 64 * 1024;

export interface Range {
  start: { line: number; character: number };
  end: { line: number; character: number };
}

export interface Diagnostic {
  range: Range;
  /** LSP's: 1 error, 2 warning, 3 information, 4 hint. */
  severity?: number;
  message: string;
}

export interface Rendered {
  status: "ok" | "error";
  items: { id?: string; kind: string; data: unknown }[];
}

const INFORMATION = 3;

/**
 * A message of Rocq's in plain words. `psatz` needs a solver, which the browser's Rocq does not have
 * and says how to install; on the remote it is ended when it takes too long, which Rocq says as an
 * anomaly to report (docs/plan.md L46).
 */
export function plain(message: string): string {
  if (/external\s+tool\s+called\s+CSDP/.test(message))
    return "psatz needs the solver CSDP, which is not here.";
  if (/csdpcert\W+exited\s+124\b/.test(message))
    return "psatz found no proof in the time that its solver has.";
  return message;
}

/**
 * The commands' output and the problems of a checked document. coq-lsp gives
 * a command's output (`Compute`, `Check`, `Print`, …) as information (3), its
 * "x is defined" notes as hints (4), and warnings and errors as 2 and 1.
 *
 * `offset` is the number of lines hidden before the document (a prelude and
 * a setup), `lines` the document's own: output of the hidden text before it is
 * not shown, output of the tests after it is, and a problem in either is
 * reported at the document's start or end, since it has no place in the text.
 * Of messages longer than `MOST_RUN` it shows a part of each command's (languages/_remote/messages.ts).
 */
export function renderRun(
  list: Diagnostic[],
  offset = 0,
  lines = Number.POSITIVE_INFINITY,
): Rendered {
  const place = (range: Range): Range => {
    const shift = (p: Range["start"]) => ({ line: p.line - offset, character: p.character });
    const start = shift(range.start);
    if (start.line < 0) return { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
    if (start.line >= lines) {
      const end = { line: Math.max(0, lines - 1), character: 0 };
      return { start: end, end };
    }
    return { start, end: shift(range.end) };
  };
  const shown = list.filter((d) => {
    const severity = d.severity ?? 1;
    return severity <= 2 || (severity === INFORMATION && d.range.start.line >= offset);
  });
  const sorted = within(shown, MOST_RUN).sort(
    (a, b) =>
      a.range.start.line - b.range.start.line || a.range.start.character - b.range.start.character,
  );
  const items: Rendered["items"] = [];
  const problems: { range: Range; severity: number; message: string; source: string }[] = [];
  let failed = false;
  for (const d of sorted) {
    const severity = d.severity ?? 1;
    if (severity === INFORMATION)
      items.push({ kind: "text/plain", data: `${d.message.trimEnd()}\n` });
    else {
      if (severity === 1) failed = true;
      problems.push({ range: place(d.range), severity, message: d.message, source: "rocq" });
    }
  }
  if (problems.length > 0)
    items.push({ kind: "application/vnd.playground.diagnostics+json", data: problems });
  return { status: failed ? "error" : "ok", items };
}

interface Hypothesis<P = string> {
  names: (string | P)[];
  def?: P | null;
  ty: P;
}

interface Goal<P = string> {
  info?: { name?: unknown };
  hyps: Hypothesis<P>[];
  ty: P;
}

interface Answer<P = string> {
  goals?: { goals: Goal<P>[]; shelf?: Goal<P>[]; given_up?: Goal<P>[] } | null;
  messages?: (string | { text: string })[];
  error?: string | null;
}

const RULE = "============================";

const hypothesis = (h: Hypothesis): string =>
  `${h.names.join(", ")}${h.def ? ` := ${h.def}` : ""} : ${h.ty}`;

/** coq-lsp's answer to `proof/goals`. */
const answerOf = <P>(reply: Record<string, unknown>) => (reply["result"] ?? {}) as Answer<P>;

/** What follows the goals: how many are shelved and admitted, the messages, an error. */
function notes(answer: Answer<unknown>): string[] {
  const parts: string[] = [];
  const shelved = answer.goals?.shelf?.length ?? 0;
  if (shelved > 0) parts.push(`${shelved} shelved`);
  const given = answer.goals?.given_up?.length ?? 0;
  if (given > 0) parts.push(`${given} admitted`);
  const said = (answer.messages ?? []).map((m) => (typeof m === "string" ? m : m.text));
  if (said.length > 0) parts.push(clip(said.join("\n\n"), MOST_NOTES));
  if (answer.error) parts.push(`Error: ${plain(answer.error)}`);
  return parts;
}

/** The goals at a position as text, the way Rocq's own toplevels print them. */
export function renderGoals(reply: Record<string, unknown>): Rendered {
  const answer = answerOf<string>(reply);
  const parts: string[] = [];
  const goals = answer.goals?.goals ?? [];
  const [first, ...rest] = goals;
  if (first) {
    parts.push(goals.length === 1 ? "1 goal" : `${goals.length} goals`);
    parts.push([...first.hyps.map(hypothesis), RULE, first.ty].join("\n"));
    rest.forEach((g, i) => {
      parts.push(`goal ${i + 2} is:\n${g.ty}`);
    });
  } else if (answer.goals) parts.push("No goals.");
  else parts.push("No proof is open here.");
  parts.push(...notes(answer));
  return { status: "ok", items: [{ kind: "text/plain", data: `${parts.join("\n\n")}\n` }] };
}

/**
 * The hypothesis `name` of goal `goal` in an answer printed as strings, as Rocq prints it
 * (`n, m : nat`); undefined if that goal has none of that name.
 */
export function hypothesisNamed(
  reply: Record<string, unknown>,
  goal: number,
  name: string,
): string | undefined {
  const found = answerOf<string>(reply).goals?.goals[goal]?.hyps.find((h) =>
    h.names.includes(name),
  );
  return found ? hypothesis(found) : undefined;
}

/**
 * Where coq-lsp's answer to `textDocument/definition` in the hidden copy `copy` puts a name,
 * if the document defines it: a location in the copy (a `Location`'s `uri`, a `LocationLink`'s
 * `targetUri`) before `line`, where the copy's text is the document's. A library's location
 * gives none.
 */
export function definitionIn(
  answer: Record<string, unknown>,
  copy: string,
  line: number,
): Range | undefined {
  const found = [answer["result"]].flat()[0] as
    | { uri?: string; range?: Range; targetUri?: string; targetSelectionRange?: Range }
    | null
    | undefined;
  if (!found || (found.targetUri ?? found.uri) !== copy) return undefined;
  const range = found.targetSelectionRange ?? found.range;
  return range && range.start.line < line ? range : undefined;
}

/** Rocq's printer tree, as coq-lsp sends it for `pp_format: "Pp"` (Rocq's `Pp.t`). */
export type Pp =
  | ["Pp_empty"]
  | ["Pp_string", string]
  | ["Pp_sized_string", number, string]
  | ["Pp_glue", Pp[]]
  | ["Pp_box", unknown, Pp]
  | ["Pp_tag", string, Pp]
  | ["Pp_print_break", number, number]
  | ["Pp_force_newline"]
  | ["Pp_comment", string[]];

/** The printer's tags that mark the name of a term: what a reader can ask about. */
const NAME_TAGS = new Set(["constr.variable", "constr.reference"]);

/** A name in a flattened text: UTF-16 offsets, the end exclusive. */
export interface NameSpan {
  name: string;
  from: number;
  to: number;
}

/**
 * A printer tree as one line of text, with the names in it. A break is its spaces
 * (the view wraps lines itself); a forced line break stays one.
 */
export function flatten(pp: unknown): { text: string; names: NameSpan[] } {
  let text = "";
  const names: NameSpan[] = [];
  const walk = (node: unknown): void => {
    if (typeof node === "string") {
      text += node;
      return;
    }
    if (!Array.isArray(node)) return;
    switch (node[0]) {
      case "Pp_string":
        if (typeof node[1] === "string") text += node[1];
        return;
      case "Pp_sized_string":
        // A string the printer counts as `n` wide: the text is the string.
        if (typeof node[2] === "string") text += node[2];
        return;
      case "Pp_comment":
        // Rocq prints a comment's strings one after the other.
        if (Array.isArray(node[1])) for (const c of node[1]) if (typeof c === "string") text += c;
        return;
      case "Pp_glue":
        if (Array.isArray(node[1])) for (const child of node[1]) walk(child);
        return;
      case "Pp_box":
        walk(node[2]);
        return;
      case "Pp_print_break":
        text += " ".repeat(typeof node[1] === "number" ? node[1] : 1);
        return;
      case "Pp_force_newline":
        text += "\n";
        return;
      case "Pp_tag": {
        const start = text.length;
        walk(node[2]);
        if (typeof node[1] !== "string" || !NAME_TAGS.has(node[1])) return;
        // The printer puts a notation's spaces inside its tag; a name's are trimmed.
        const word = text.slice(start);
        const from = start + (word.length - word.trimStart().length);
        const to = start + word.trimEnd().length;
        if (to > from) names.push({ name: text.slice(from, to), from, to });
        return;
      }
    }
  };
  walk(pp);
  return { text, names };
}

/** The goals kind (the framework's D95); the protocol's public names hold it only as a key of `KINDS`. */
export const GOALS_KIND = "application/vnd.playground.goals+json" satisfies KnownKind;

/** A name of a term Rocq can be asked `About`: a qualified identifier. */
export const ROCQ_NAME = /^[\p{L}_][\p{L}\p{N}_']*(?:\.[\p{L}_][\p{L}\p{N}_']*)*$/u;

/** A tag's id holds the goal it is in and the name it marks: `<goal>.<count>:<name>`. */
export function tagId(goal: number, count: number, name: string): string {
  return `${goal}.${count}:${name}`;
}

/** The goal and the name of a tag's id; undefined for an id this worker did not make. */
export function parseTagId(id: string): { goal: number; name: string } | undefined {
  const m = /^(\d+)\.\d+:(.+)$/s.exec(id);
  return m ? { goal: Number(m[1]), name: m[2] as string } : undefined;
}

/** The goals item's id holds where they were asked: `goals@<line>:<character>`. */
export function goalsId(position: { line: number; character: number }): string {
  return `goals@${position.line}:${position.character}`;
}

/** Where goals were asked, from the item's id; undefined for an id this worker did not make. */
export function parseGoalsId(id: string): { line: number; character: number } | undefined {
  const m = /^goals@(\d+):(\d+)$/.exec(id);
  return m ? { line: Number(m[1]), character: Number(m[2]) } : undefined;
}

/** An identifier as coq-lsp sends one, `["Id", "base"]`. */
const identifier = (id: unknown): string | undefined =>
  Array.isArray(id) && id[0] === "Id" && typeof id[1] === "string" ? id[1] : undefined;

/**
 * A goal's name as Rocq prints it, `?base`; undefined for a goal the proof gave none (most:
 * only `?[base]` and `Set Generate Goal Names` name one). From Rocq 9.3 a name may be a path,
 * `?S.O` for the case `O` within the case `S`, which coq-lsp sends with the innermost
 * qualifier first, `{ dirpath: ["DirPath", [["Id", "S"]]], basename: ["Id", "O"] }`.
 */
export function goalName(name: unknown): string | undefined {
  let path = [identifier(name)];
  if (typeof name === "object" && name !== null && "basename" in name) {
    const { dirpath, basename } = name as { dirpath?: unknown; basename: unknown };
    const outer = Array.isArray(dirpath) && Array.isArray(dirpath[1]) ? dirpath[1] : [];
    path = [...outer.map(identifier).reverse(), identifier(basename)];
  }
  return path.includes(undefined) ? undefined : `?${path.join(".")}`.slice(0, MAX_GOAL_NAME_LENGTH);
}

/**
 * The goals at `position` as the goals kind, from an answer with printer trees: each goal with
 * its name, if it has one, and each hypothesis and conclusion a text whose names are tags. No
 * proof, or no goals left, is a line of text; what follows the goals (shelved, admitted,
 * messages) is one more.
 *
 * Within the kind's limits whatever Rocq prints: the goals past `MAX_GOALS` and the
 * hypotheses past `MAX_HYPOTHESES` are counted in that last line, names past
 * `MAX_HYPOTHESIS_NAMES` join the last one, and the tags past `MAX_TAGS` are left out (their text stays).
 */
export function goalsItems(
  reply: Record<string, unknown>,
  position: { line: number; character: number },
): Rendered {
  const answer = answerOf<Pp>(reply);
  const items: Rendered["items"] = [];
  const goals = answer.goals?.goals ?? [];
  const left: string[] = [];
  if (goals.length > 0) {
    let count = 0;
    const tagged = (goal: number, pp: unknown) => {
      const { text, names } = flatten(pp);
      const tags = [];
      for (const n of names) {
        if (count >= MAX_TAGS) break;
        const id = tagId(goal, count, n.name);
        if (id.length > MAX_TAG_ID_LENGTH) continue;
        tags.push({ id, from: n.from, to: n.to });
        count++;
      }
      return tags.length > 0 ? { text, tags } : { text };
    };
    const shown = goals.slice(0, MAX_GOALS);
    const more = (n: number, one: string, many: string) => `${n} more ${n === 1 ? one : many}`;
    if (goals.length > shown.length) left.push(more(goals.length - shown.length, "goal", "goals"));
    const data = {
      goals: shown.map((g, i) => {
        if (g.hyps.length > MAX_HYPOTHESES)
          left.push(
            `goal ${i + 1}: ${more(g.hyps.length - MAX_HYPOTHESES, "hypothesis", "hypotheses")}`,
          );
        const name = goalName(g.info?.name);
        return {
          ...(name === undefined ? {} : { name }),
          hypotheses: g.hyps.slice(0, MAX_HYPOTHESES).map((h) => {
            const all = h.names.map((n) => (typeof n === "string" ? n : flatten(n).text));
            const names = all.slice(0, MAX_HYPOTHESIS_NAMES);
            const last = names.length - 1;
            if (all.length > MAX_HYPOTHESIS_NAMES) names[last] = all.slice(last).join(", ");
            // A local definition reads `x := 1 : nat`, as Rocq prints it.
            if (h.def) names[last] = `${names[last]} := ${flatten(h.def).text}`;
            return {
              names: names.map((n) => n.slice(0, MAX_HYPOTHESIS_NAME_LENGTH)),
              type: tagged(i, h.ty),
            };
          }),
          conclusion: tagged(i, g.ty),
        };
      }),
    };
    items.push({ id: goalsId(position), kind: GOALS_KIND, data });
  } else
    items.push({
      kind: "text/plain",
      data: answer.goals ? "No goals.\n" : "No proof is open here.\n",
    });
  const after = [...left, ...notes(answer)];
  if (after.length > 0) items.push({ kind: "text/plain", data: `${after.join("\n\n")}\n` });
  return { status: "ok", items };
}
