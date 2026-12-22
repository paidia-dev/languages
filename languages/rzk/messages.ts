/**
 * What Rzk says, as what the page shows: diagnostics with places in the document, a hole's goal as
 * the goals kind (the framework's D95), and the summary of a check.
 */
import {
  type Goals,
  type KnownKind,
  MAX_GOAL_NAME_LENGTH,
  MAX_HYPOTHESES,
  MAX_HYPOTHESIS_NAME_LENGTH,
} from "@paidia/protocol";
import type { Diagnostic } from "@paidia/worker";
import type { Answer, Found, Hole } from "./engine.ts";

/** The document's path, as Rzk names it in its messages. */
export const MAIN = "main.rzk";

export const GOALS_KIND = "application/vnd.playground.goals+json" satisfies KnownKind;

const SEVERITY = { error: 1, warning: 2, information: 3, hint: 4 } as const;

/** What ends the word that a diagnostic marks. */
const DELIMITER = /[\s()[\]{},;]/;

/** The range of the word at a line and a column that Rzk counts from 1, in code points. */
export function place(lines: string[], line: number, column: number | null): Diagnostic["range"] {
  const at = Math.min(Math.max(line, 1), lines.length) - 1;
  const text = lines[at] ?? "";
  // Without a column it is about a whole declaration.
  if (column === null)
    return {
      start: { line: at, character: text.length - text.trimStart().length },
      end: { line: at, character: text.length },
    };
  const start = [...text].slice(0, column - 1).join("").length;
  const word = text.slice(start).split(DELIMITER, 1)[0] ?? "";
  // A bracket or a line's end marks one character.
  return {
    start: { line: at, character: start },
    end: { line: at, character: start + Math.max(1, word.length) },
  };
}

/**
 * Rzk's message without its own place, which the diagnostic's place says. The lines it names in
 * the text count from the reader's code, and a hidden one is said to be hidden. The language server
 * names the file by its whole path.
 */
export function message(text: string, firstLine = 0): string {
  return text
    .replaceAll(`/${MAIN}`, MAIN)
    .replace(/^(Hole(?: \?\S+)?) at main\.rzk:\d+:\d+/, "$1")
    .split("\n")
    .filter((line) => !/^main\.rzk(?: \(line \d+(?:, column \d+)?\))?:$/.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/main\.rzk:(\d+):(\d+)/g, (_, line, column) =>
      Number(line) > firstLine
        ? `line ${Number(line) - firstLine}, column ${column}`
        : "in the hidden lines before the code",
    )
    .trim();
}

/** A syntax error's words without its place, which the diagnostic's place says. */
export const syntaxMessage = (text: string) =>
  (text.split("\n")[0] ?? "").replace(/ at (?:line \d+, column \d+|end of file):?/g, "").trim();

/** A syntax error's place and words: Rzk says `syntax error at line 3, column 5 before `x'`. */
function syntaxError(lines: string[], text: string): Diagnostic {
  // A layout error names the token before the place it is at: the last place is the one to show.
  const places = [...text.matchAll(/line (\d+), column (\d+)/g)];
  const last = places.at(-1);
  // At the end of the text Rzk says only that.
  const line = last ? Number(last[1]) : lines.length;
  return {
    range: place(lines, line, last ? Number(last[2]) : null),
    severity: 1,
    source: "rzk",
    code: "parse-error",
    message: syntaxMessage(text),
  };
}

/** Whether what was found is in the reader's code, not in the hidden lines before it. */
const shown = ({ location }: Found, firstLine: number) =>
  (location?.line ?? firstLine + 1) > firstLine;

/**
 * The diagnostics of an answer; the holes, whose goals are an output of their own, among them. Of the
 * hidden lines only the errors.
 */
export function diagnostics(document: string, answer: Answer, firstLine = 0): Diagnostic[] {
  const lines = document.split("\n");
  if ("stopped" in answer)
    return [
      {
        range: place(lines, firstLine + 1, null),
        severity: 1,
        source: "rzk",
        message: `Rzk stopped: ${answer.stopped}.`,
      },
    ];
  if ("parse" in answer) return [syntaxError(lines, answer.parse.message)];
  return answer.diagnostics
    .filter((found) => found.severity === "error" || shown(found, firstLine))
    .map((found) => ({
      range: place(lines, found.location?.line ?? firstLine + 1, found.location?.column ?? null),
      severity: SEVERITY[found.severity],
      source: "rzk",
      code: found.code,
      message: message(found.message, firstLine),
    }));
}

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** `?name`, or `?` for a hole without one. */
export const title = (hole: Hole) => `?${hole.name ?? ""}`;

/** The type to give; a shape's goal says the tope it lies in. */
function conclusion({ goal, shape }: Hole): string {
  return shape ? `(${shape.binder} : ${goal} | ${shape.tope})` : goal;
}

/** The holes of the reader's code. */
export const holesOf = (answer: Answer, firstLine = 0): (Found & { hole: Hole })[] =>
  "diagnostics" in answer
    ? answer.diagnostics.filter(
        (d): d is Found & { hole: Hole } => d.hole !== null && shown(d, firstLine),
      )
    : [];

/** What the check says at its end when it found no error. */
export function summary(answer: Answer, firstLine = 0): string {
  const holes = holesOf(answer, firstLine).length;
  if (holes === 0) return "Everything is ok!\n";
  return `Checked, with ${plural(holes, "hole")} left to fill.\n`;
}

/**
 * A hole as the goals kind: the cube variables, the topes assumed and the variables in scope, over
 * the type to give. `×` marks what a modality keeps the hole from using, as in Rzk's own text.
 */
export function goalOf(hole: Hole): { data: Goals; left?: string } {
  const mode = (m: { modality: string; locks: string; accessible: boolean }) => ({
    before: m.accessible ? "" : "× ",
    after:
      m.modality === "_id" && m.locks === "_id"
        ? ""
        : `  [modality: ${m.modality}, locks: ${m.locks}]`,
  });
  const entry = (name: string, type: string, m: Parameters<typeof mode>[0]) => ({
    names: [`${mode(m).before}${name}`.slice(0, MAX_HYPOTHESIS_NAME_LENGTH)],
    type: { text: `${type}${mode(m).after}` },
  });
  const all = [
    ...hole.cubeVars.map((v) => entry(v.name, v.type, v)),
    ...hole.topeInfo.filter((t) => t.tope !== "⊤").map((t) => entry("tope", t.tope, t)),
    ...hole.termVars.map((v) => entry(v.name, v.type, v)),
  ];
  const more = all.length - MAX_HYPOTHESES;
  return {
    data: {
      goals: [
        {
          name: title(hole).slice(0, MAX_GOAL_NAME_LENGTH),
          hypotheses: all.slice(0, MAX_HYPOTHESES),
          conclusion: { text: conclusion(hole) },
        },
      ],
    },
    ...(more > 0 ? { left: `${plural(more, "more name")} in scope\n` } : {}),
  };
}

/**
 * Sorts the lines Rzk writes while it checks. `[ 2 out of 5 ] Checking #define f` begins a step,
 * which the page names if the step takes too long. What a `#compute` asks and its answer are the
 * program's output, and so is what `"verbosity" = "debug"` traces. The first `hidden` commands are not
 * the reader's: nothing of them is printed.
 */
export function progress(on: { step(name: string): void; print(text: string): void }, hidden = 0) {
  let command = 0;
  const print = (text: string) => {
    if (command > hidden || hidden === 0) on.print(text);
  };
  return (line: string) => {
    const [, number, said] = /^\[ (\d+) out of \d+ \](.*)$/.exec(line) ?? [];
    if (said === undefined) {
      if (!line.startsWith("Checking module from ")) print(`${line}\n`);
      return;
    }
    command = Number(number);
    // An answer is set in by one more space than a step.
    const answer = said.startsWith("  ");
    if (!answer) on.step(said.trim());
    if (answer || said.startsWith(" Computing ")) print(`${answer ? said : said.trim()}\n`);
  };
}
