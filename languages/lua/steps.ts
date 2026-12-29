/**
 * What the steps of a program (../frames.ts) need to know of its text: where each statement begins and ends, and the
 * names of the functions. Lua itself says only on which line a call is (./steps.lua).
 */
import type { TextDocument } from "@paidia/worker";
import { ownLines, type Place } from "../trace.ts";
import { blank, OPENS } from "./scan.ts";

/** What ends a line whose statement goes on, and what begins the next one. */
const GOES_ON = /(?:(?<!:):|[-+*/%^#&~|<=,.]|\b(?:and|or|not))$/;
const GOES_BACK = /^(?:[-+*/%^&|<>=,.]|~=|:(?!:)|(?:and|or)\b)/;
/** What only orders the text. */
const QUIET =
  /^(?:end|else|repeat|do)\b|^(?:local\s+)?function\b|^(?:local\s+)?[\w.]+\s*=\s*function\b/;

export interface Statements {
  /** The statement on a line, from 1. */
  placeOf(line: number): Place | undefined;
  /** The assignments that `steps.lua` reads. */
  preamble: string;
}

/** The first line of each line's statement, both from 0; -1 for a line without code. */
function beginnings(lines: readonly string[]): number[] {
  /** What is open: a bracket or a function, and the statement that it is in; or another block. */
  const open: { is: "bracket" | "function" | "block"; statement: number }[] = [];
  const begins: number[] = [];
  let before = -1;
  for (const [i, line] of lines.entries()) {
    const code = line.trim();
    if (!code) {
      begins.push(-1);
      continue;
    }
    const joins =
      before >= 0 && (GOES_ON.test((lines[before] ?? "").trim()) || GOES_BACK.test(code));
    const around = open.at(-1);
    const isPart = around?.is === "bracket" || (around?.is === "function" && /^end\b/.test(code));
    const begin = isPart ? around.statement : joins ? (begins[before] ?? i) : i;
    for (const [word] of code.matchAll(/\w+|[(){}[\]]/g))
      if (/^[({[]$/.test(word)) open.push({ is: "bracket", statement: begin });
      else if (OPENS.has(word))
        open.push({ is: word === "function" ? "function" : "block", statement: begin });
      else if (/^(?:[)}\]]|end|until)$/.test(word)) open.pop();
    begins.push(begin);
    before = i;
  }
  return begins;
}

export function statements(document: TextDocument): Statements {
  const isOwn = ownLines(document);
  const source = blank(document.text, "comments").split("\n");
  const clean = blank(document.text).split("\n");
  const begins = beginnings(clean);
  const table = (entries: string[]) => `{ ${entries.join(", ")} }`;
  const own = [...source.keys()].filter(isOwn);
  return {
    placeOf(line) {
      const first = begins[line - 1] ?? -1;
      if (first < 0 || !isOwn(first)) return undefined;
      const last = begins.lastIndexOf(first);
      const [begin = "", end = ""] = [source[first], source[last]];
      const code = begin.trim();
      return {
        title: last === first ? code : `${code} …`,
        range: {
          start: { line: first, character: begin.indexOf(code) },
          end: { line: last, character: end.trimEnd().length },
        },
        isQuiet: QUIET.test(code),
      };
    },
    preamble: [
      `local first, last = ${(own[0] ?? 0) + 1}, ${(own.at(-1) ?? 0) + 1}`,
      `local begins = ${table(begins.flatMap((from, i) => (from < 0 || from === i ? [] : [`[${i + 1}] = ${from + 1}`])))}`,
      `local names = ${table(
        clean.flatMap((line, i) => {
          const [, declared, given] =
            /\bfunction\s+([\w.:]+)|([\w.]+)\s*=\s*function\b/.exec(line) ?? [];
          const name = declared ?? given;
          return name ? [`[${i + 1}] = "${name}"`] : [];
        }),
      )}`,
      "",
    ].join("\n"),
  };
}
