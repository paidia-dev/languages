/**
 * Agda's messages, goals and contexts as what the host shows: LSP diagnostics
 * and the text of the outputs. Shared by the two workers.
 */
import type { Diagnostic } from "@code-playgrounds/worker";
import {
  type Goal,
  type GoalContext,
  type Message,
  type Response,
  type SourceRange,
  toPosition,
} from "./messages.ts";

const RULE = "—".repeat(24);

function range(document: string, at: SourceRange | undefined): Diagnostic["range"] {
  if (at === undefined) return { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
  const start = toPosition(document, at.line, at.column);
  let end = toPosition(document, at.endLine, at.endColumn);
  // A range of no width (an end before its start, at a line's end) still marks a character.
  if (end.line === start.line && end.character <= start.character)
    end = { line: start.line, character: start.character + 1 };
  return { start, end };
}

export function messageDiagnostic(document: string, message: Message): Diagnostic {
  return {
    range: range(document, message.range),
    severity: message.severity === "error" ? 1 : 2,
    source: "agda",
    ...(message.code === undefined ? {} : { code: message.code }),
    message: message.text,
  };
}

export function goalDiagnostic(document: string, goal: Goal): Diagnostic {
  return {
    range: range(document, goal.range),
    severity: 3,
    source: "agda",
    code: "Goal",
    message: `?${goal.id} : ${goal.type}`,
  };
}

/** A meta variable that nothing solved: Agda's batch mode calls it an error. */
export function unsolvedDiagnostic(
  document: string,
  meta: Response["invisibleGoals"][number],
): Diagnostic {
  return {
    range: range(document, meta.range),
    severity: 1,
    source: "agda",
    code: "UnsolvedMetaVariables",
    message: `Unsolved meta variable ${meta.name} : ${meta.type}`,
  };
}

/** The diagnostic for a run that gave no answer: Agda crashed or printed nothing. */
export function stoppedDiagnostic(reason: string): Diagnostic {
  return {
    range: range("", undefined),
    severity: 1,
    source: "agda",
    message: `Agda stopped: ${reason}`,
  };
}

/** The diagnostics of a load: its messages and its goals. */
export function diagnosticsOf(document: string, load: Response | undefined): Diagnostic[] {
  if (!load) return [];
  return [
    ...load.messages.map((m) => messageDiagnostic(document, m)),
    ...load.goals.map((g) => goalDiagnostic(document, g)),
    ...load.invisibleGoals.map((m) => unsolvedDiagnostic(document, m)),
  ];
}

/** A goal and its context as Agda's editors show it. */
export function showContext(goal: GoalContext): string {
  const lines = [`Goal: ${goal.type}`];
  if (goal.have !== undefined) lines.push(`Have: ${goal.have}`);
  lines.push(RULE);
  for (const e of goal.entries) if (e.inScope) lines.push(`${e.name} : ${e.type}`);
  return lines.join("\n");
}

/** Does the position lie in the range (an end column is exclusive)? */
export function contains(
  document: string,
  at: SourceRange,
  position: { line: number; character: number },
): boolean {
  const r = range(document, at);
  const after = (p: { line: number; character: number }, q: { line: number; character: number }) =>
    p.line > q.line || (p.line === q.line && p.character >= q.character);
  return after(position, r.start) && !after(position, r.end);
}
