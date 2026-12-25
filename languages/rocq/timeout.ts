/**
 * Rocq's time limits in the browser, which has no timer that could end a computation: `Timeout 5 …`, the tactic
 * `timeout 5 …` and `Set Default Timeout 5.` run without their limit (./timer.py), and the reader is told
 * at each.
 */
import type { Diagnostic } from "./render.ts";

/** `text` with its comments, which nest, and its strings as spaces. */
function code(text: string): string {
  let depth = 0;
  return text.replace(/\(\*|\*\)|"(?:[^"]|"")*"|[^\n]/g, (piece) => {
    if (piece === "(*") depth++;
    const kept = depth === 0 && piece.length === 1;
    if (piece === "*)" && depth > 0) depth--;
    return kept ? piece : piece.replace(/[^\n]/g, " ");
  });
}

/**
 * The command and the option; the tactic where a tactic may begin and with another one after it, since a
 * program may have the name.
 */
const LIMIT =
  /\bTimeout\s+\d+|(?<=(?:^|[.;[(|{}+*-]|=>|\bLtac\s[^.]*:=|\b(?:all:|by|do \d+|else|first|once|progress|repeat|solve|then|try))\s*)timeout\s+[\w']+(?=\s+[\p{L}_([])/gu;

let last: { text: string; list: Diagnostic[] } | undefined;

/** A warning at each time limit of a document. It is asked at each sentence: the last answer is kept. */
export function withoutLimit(text: string): Diagnostic[] {
  if (last?.text !== text) last = { text, list: limits(text) };
  return last.list;
}

function limits(text: string): Diagnostic[] {
  return [...code(text).matchAll(LIMIT)].map(({ 0: found, index }) => {
    const before = text.slice(0, index).split("\n");
    const line = before.length - 1;
    const character = (before.at(-1) ?? "").length;
    return {
      range: { start: { line, character }, end: { line, character: character + "timeout".length } },
      severity: 2,
      message: `Rocq has no timer in the browser: \`${found.replace(/\s+/g, " ")}\` sets no limit here.`,
    };
  });
}
