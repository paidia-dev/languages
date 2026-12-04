/**
 * What the Rocq package's outputs show, from coq-lsp's answers: `run` from
 * the diagnostics of a checked document (the framework's docs/plan.md D29), `goals` from a
 * `proof/goals` answer printed as strings (`pp_format: "Str"`).
 */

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
  items: { kind: string; data: unknown }[];
}

const INFORMATION = 3;

/**
 * The commands' output and the problems of a checked document. coq-lsp gives
 * a command's output (`Compute`, `Check`, `Print`, …) as information (3), its
 * "x is defined" notes as hints (4), and warnings and errors as 2 and 1.
 *
 * `offset` is the number of lines hidden before the document (a prelude and
 * a setup), `lines` the document's own: output of the hidden text before it is
 * not shown, output of the tests after it is, and a problem in either is
 * reported at the document's start or end, since it has no place in the text.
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
  const sorted = [...list].sort(
    (a, b) =>
      a.range.start.line - b.range.start.line || a.range.start.character - b.range.start.character,
  );
  const items: Rendered["items"] = [];
  const problems: { range: Range; severity: number; message: string; source: string }[] = [];
  let failed = false;
  for (const d of sorted) {
    const severity = d.severity ?? 1;
    if (severity === INFORMATION) {
      if (d.range.start.line >= offset)
        items.push({ kind: "text/plain", data: `${d.message.trimEnd()}\n` });
    } else if (severity <= 2) {
      if (severity === 1) failed = true;
      problems.push({ range: place(d.range), severity, message: d.message, source: "rocq" });
    }
  }
  if (problems.length > 0)
    items.push({ kind: "application/vnd.playground.diagnostics+json", data: problems });
  return { status: failed ? "error" : "ok", items };
}

interface Hypothesis {
  names: string[];
  def?: string | null;
  ty: string;
}

interface Goal {
  hyps: Hypothesis[];
  ty: string;
}

interface Answer {
  goals?: { goals: Goal[]; shelf?: Goal[]; given_up?: Goal[] } | null;
  messages?: (string | { text: string })[];
  error?: string | null;
}

const RULE = "============================";

const hypothesis = (h: Hypothesis): string =>
  `${h.names.join(", ")}${h.def ? ` := ${h.def}` : ""} : ${h.ty}`;

/** The goals at a position as text, the way Rocq's own toplevels print them. */
export function renderGoals(reply: Record<string, unknown>): Rendered {
  const failure = reply["error"] as { message?: string } | undefined;
  if (failure) throw new Error(failure.message ?? "coq-lsp failed");
  const answer = (reply["result"] ?? {}) as Answer;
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
  const shelved = answer.goals?.shelf?.length ?? 0;
  if (shelved > 0) parts.push(`${shelved} shelved`);
  const given = answer.goals?.given_up?.length ?? 0;
  if (given > 0) parts.push(`${given} admitted`);
  for (const m of answer.messages ?? []) parts.push(typeof m === "string" ? m : m.text);
  if (answer.error) parts.push(`Error: ${answer.error}`);
  return { status: "ok", items: [{ kind: "text/plain", data: `${parts.join("\n\n")}\n` }] };
}
