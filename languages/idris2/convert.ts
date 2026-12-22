/** The compiler's words as what a page shows: diagnostics, places and goals. */
import {
  type Item,
  type KnownKind,
  MAX_GOAL_NAME_LENGTH,
  MAX_GOALS,
  MAX_HYPOTHESES,
  MAX_HYPOTHESIS_NAME_LENGTH,
  MAX_TAG_ID_LENGTH,
  MAX_TAGS,
  type Position,
  type Range,
} from "@paidia/protocol";
import type { Diagnostic } from "@paidia/worker";
import type { Hole } from "./compiler.ts";
import { namesIn, slice, utf16Range } from "./text.ts";

export const GOALS = "application/vnd.playground.goals+json" satisfies KnownKind;
export const DIAGNOSTICS = "application/vnd.playground.diagnostics+json" satisfies KnownKind;
export const CODE = "application/vnd.playground.code+json" satisfies KnownKind;

export const textItem = (data: string): Item => ({ kind: "text/plain", data });
export const diagnosticsItem = (data: Diagnostic[]): Item => ({ kind: DIAGNOSTICS, data });

export const problem = (message: string, range: Range): Diagnostic => ({
  range,
  severity: 1,
  source: "idris2",
  message: message.trim(),
});

/** A place in a module as the compiler writes it: `Main:3:5--3:9`. */
const placeIn = (module: string): RegExp =>
  new RegExp(
    `(?<![\\p{L}\\p{N}_.'])${module.replaceAll(".", "\\.")}:(\\d+):(\\d+)--(\\d+):(\\d+)`,
    "gu",
  );

/**
 * A message with the code at each place instead of its line number, and with no excerpts, for the
 * editor: its worker is not told how many lines of the text are hidden from the reader.
 */
export const quotePlaces = (message: string, module: string, text: string): string =>
  message
    .replace(/\n *\d+ \| .*(?=\n|$)|\n +\^+(?=\n|$)/g, "")
    .replace(placeIn(module), (_, ...places: string[]) => {
      const [line = 1, column = 1, endLine = 1, endColumn = 1] = places.slice(0, 4).map(Number);
      const code = slice(
        text,
        utf16Range(text, {
          start: { line: line - 1, character: column - 1 },
          end: { line: endLine - 1, character: endColumn - 1 },
        }),
      );
      const [first = "", ...more] = code.split("\n");
      return `\`${first}${more.length > 0 ? " …" : ""}\``;
    })
    .trimEnd();

/**
 * A message with its places as the reader counts lines: `Main:3:5--3:9`, and the lines of an
 * excerpt, ` 3 | f x = 1`. The first `firstLine` lines are not in the reader's editor: a place
 * there is named as one of the setup.
 */
export function shiftLines(message: string, module: string, firstLine: number): string {
  if (firstLine === 0) return message;
  const inSetup = (line: string) => Number(line) <= firstLine;
  const shift = (line: string) => String(Number(line) - firstLine);
  return message
    .replace(
      placeIn(module),
      (_, line: string, column: string, endLine: string, endColumn: string) =>
        inSetup(line)
          ? `the setup, line ${line}`
          : `${module}:${shift(line)}:${column}--${shift(endLine)}:${endColumn}`,
    )
    .replace(/^( *)(\d+)( \| )/gm, (_, indent: string, line: string, bar: string) =>
      inSetup(line)
        ? `${indent}${" ".repeat(line.length)}${bar}`
        : `${indent}${shift(line).padStart(line.length)}${bar}`,
    );
}

/**
 * What the REPL says of an expression that is wrong, at the expression in the document. The
 * REPL ends its message with the place in what it was given, where the expression's first line is
 * line 1 and each line has `before` characters of our own, and an excerpt.
 */
export function expressionProblem(
  text: string,
  message: string,
  range: Range,
  before: number,
): Diagnostic {
  const place = /\n*\(Interactive\):(\d+):(\d+)--(\d+):(\d+)[\s\S]*$/.exec(message);
  if (place === null) return problem(message, range);
  const [line = 1, column = 1, endLine = 1, endColumn = 1] = place.slice(1).map(Number);
  const at = (line: number, column: number) => ({
    line: range.start.line + line - 1,
    character: Math.max(0, column - 1 - before),
  });
  return problem(
    message.slice(0, place.index),
    utf16Range(text, { start: at(line, column), end: at(endLine, endColumn) }),
  );
}

/**
 * Why the REPL makes no program of a module, at the place its message ends with, or else at the
 * module's `main`. Under a place it quotes our own command, whose line 1 is another one.
 */
export function compileProblem(
  text: string,
  module: string,
  message: string,
  main: Range,
): Diagnostic {
  const excerpt = /(?:\s*\n *(?:\d+ \|.*|\^+))*\s*$/;
  const place = new RegExp(placeIn(module).source + excerpt.source, "u").exec(message);
  const [line = 1, column = 1, endLine = 1, endColumn = 1] = (place ?? []).slice(1).map(Number);
  const range = {
    start: { line: line - 1, character: column - 1 },
    end: { line: endLine - 1, character: endColumn - 1 },
  };
  return problem(
    message
      .slice(0, place?.index)
      .replace(/\(Interactive\):[\s\S]*$/, "")
      .replace(/^Error: /, ""),
    place ? utf16Range(text, range) : main,
  );
}

/**
 * Holes as the goals kind: what each may use over its type, each name in a type a tag (`tagOf`).
 * Within the kind's limits; `left` counts what did not fit.
 */
export function goalsOf(
  holes: Hole[],
  title: (hole: Hole) => string,
): { item: Item; left: number } {
  let count = 0;
  let left = Math.max(0, holes.length - MAX_GOALS);
  const goals = holes.slice(0, MAX_GOALS).map((hole) => {
    const { line, character } = hole.range.start;
    const tagged = (text: string) => {
      const tags = [];
      for (const { name, from, to } of namesIn(text)) {
        const id = `${count}@${line}:${character}:${name}`;
        if (count >= MAX_TAGS || id.length > MAX_TAG_ID_LENGTH) break;
        tags.push({ id, from, to });
        count++;
      }
      return tags.length > 0 ? { text, tags } : { text };
    };
    left += Math.max(0, hole.premises.length - MAX_HYPOTHESES);
    return {
      name: title(hole).slice(0, MAX_GOAL_NAME_LENGTH),
      hypotheses: hole.premises.slice(0, MAX_HYPOTHESES).map(({ name, type, uses }) => ({
        names: [`${uses === "any" ? "" : `${uses} `}${name}`.slice(0, MAX_HYPOTHESIS_NAME_LENGTH)],
        type: tagged(type),
      })),
      conclusion: tagged(hole.type),
    };
  });
  return { item: { id: "holes", kind: GOALS, data: { goals } }, left };
}

/** The name a tag stands for and where its hole starts; undefined for an id that is not ours. */
export function tagOf(id: string): { name: string; at: Position } | undefined {
  const [, line, character, name] = /^\d+@(\d+):(\d+):(.+)$/s.exec(id) ?? [];
  if (name === undefined) return undefined;
  return { name, at: { line: Number(line), character: Number(character) } };
}
