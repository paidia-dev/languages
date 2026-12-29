/**
 * What inkjs makes of a story: its mistakes at their places, the tree of its knots, and a play of it. Its
 * places count from 1, those of the protocol from 0.
 */
import type { Range } from "@paidia/protocol";
import type { Diagnostic, TextDocument } from "@paidia/worker";
import {
  Compiler,
  CompilerOptions,
  type Parsed,
  type Place,
  type Stats,
  type Story,
} from "inkjs/full";
import { inFile, type Mistake } from "../beside.ts";

export interface Reading {
  document: TextDocument;
  faults: Diagnostic[];
  /** Missing after an error. */
  story?: Story;
  /** The parsed story: missing where the text could not be read to its end. */
  parsed?: Parsed;
  stats?: Stats | null;
}

/** A place in the story's own text; none for one in a file that it includes. */
export function rangeOf(place: Place | null | undefined): Range | undefined {
  if (!place || place.fileName) return undefined;
  return {
    start: { line: place.startLineNumber - 1, character: place.startCharacterNumber - 1 },
    end: { line: place.endLineNumber - 1, character: place.endCharacterNumber - 1 },
  };
}

/** `RUNTIME ERROR: 'null' line 6: …`, `ERROR: 'more.ink' line 3: …`, `TODO: line 2: …` */
const SAID = /^(?:RUNTIME )?(?:ERROR|WARNING|TODO): (?:'([^']*)' )?(?:line (\d+): )?(.*)$/;

const INCLUDE = /INCLUDE\s+(.*\S)/;

/**
 * A message of inkjs as a diagnostic. It names the line; the place is what the message quotes, where the line
 * has that once, else the line without its margins. A message of an included file is at the line that includes it.
 */
function fault(document: TextDocument, said: string, severity: 1 | 2 | 3): Diagnostic {
  const [, file, nth, message = said] = SAID.exec(said) ?? [];
  // The story itself is `null` in a message as it runs.
  if (file && file !== "null")
    return {
      ...inFile(document, file, INCLUDE, [{ line: Number(nth), message }], "ink"),
      severity,
    };
  const line = nth ? Number(nth) - 1 : document.firstLine;
  const row = document.text.split("\n")[line] ?? "";
  const quoted = /'([^']+)'/.exec(message)?.[1] ?? "";
  const parts = quoted ? row.split(quoted) : [];
  const start = parts.length === 2 ? (parts[0] ?? "").length : row.length - row.trimStart().length;
  const end = parts.length === 2 ? start + quoted.length : row.trimEnd().length;
  return {
    range: { start: { line, character: start }, end: { line, character: end } },
    severity,
    source: "ink",
    message: severity === 3 ? `TODO: ${message}` : message,
  };
}

function compile(document: TextDocument): Reading {
  const faults: Diagnostic[] = [];
  /** The mistakes in the files that the story includes, by the file's name. */
  const beside = new Map<string, Mistake[]>();
  const say = (message: string, type: 0 | 1 | 2) => {
    // After its first line a message only repeats what `LoadInkFileContents` threw.
    const [said = ""] = message.split("\n");
    const [, file, line, text = said] = SAID.exec(said) ?? [];
    if (!file) faults.push(fault(document, said, type === 2 ? 1 : type === 1 ? 2 : 3));
    else if (type === 2)
      beside.set(file, [...(beside.get(file) ?? []), { line: Number(line), message: text }]);
  };
  const files = {
    ResolveInkFilename: (name: string) => name,
    LoadInkFileContents: (name: string) => {
      const file = document.files.find((f) => f.name === name);
      if (!file) throw new Error("there is no such file beside the story");
      return file.text;
    },
  };
  const compiler = new Compiler(document.text, new CompilerOptions(null, [], false, say, files));
  let story: Story | undefined;
  let parsed: Parsed | undefined;
  try {
    story = compiler.Compile();
  } catch {
    // The errors are said already.
  }
  try {
    parsed = compiler.parsedStory;
  } catch {
    // Nothing was parsed.
  }
  for (const [name, mistakes] of beside)
    faults.push(inFile(document, name, INCLUDE, mistakes, "ink"));
  return {
    ...{ document, faults, stats: compiler.GenerateStats() },
    ...(story && faults.every((f) => f.severity !== 1) ? { story } : {}),
    ...(parsed ? { parsed } : {}),
  };
}

let newest: Reading | undefined;
/** What inkjs makes of a document. The editor and the outputs ask for one text many times. */
export function read(document: TextDocument): Reading {
  const same =
    newest?.document.text === document.text &&
    JSON.stringify(newest.document.files) === JSON.stringify(document.files);
  if (!newest || !same) newest = compile(document);
  return newest;
}

/** A line that the story has told. */
export interface Line {
  text: string;
  /** From the first piece of its text to the last one. */
  range?: Range;
}
export interface Played {
  lines: Line[];
  /** The text of the last choice taken. */
  taken?: string;
  choices: string[];
  /** What went wrong as it ran, and that it had to be stopped. */
  faults: Diagnostic[];
  value(name: string): unknown;
}

/** The lines that a story may tell in a turn, and the time that it may take for one. */
const LINES = 500;
const LINE_MS = 1500;

const before = (a: Range, b: Range) =>
  a.start.line < b.start.line ||
  (a.start.line === b.start.line && a.start.character <= b.start.character);

/** The line that the story stands at, with its tags, and the place of its text. */
function told({ currentText, currentTags, state }: Story): Line | undefined {
  const tags = (currentTags ?? []).map((tag) => `# ${tag}`);
  const text = [currentText?.trim(), ...tags].filter(Boolean).join("  ");
  if (!text) return undefined;
  const pieces = state.outputStream.flatMap(({ value, debugMetadata }) => {
    const range = typeof value === "string" && value.trim() ? rangeOf(debugMetadata) : undefined;
    return range ? [range] : [];
  });
  const [first] = pieces;
  if (!first) return { text };
  const last = pieces.findLast((piece) => before(first, piece)) ?? first;
  return { text, range: { start: first.start, end: last.end } };
}

/**
 * Plays the story from its start: `picks` are the choices taken, each by its place among those open then.
 * `seed` is where its chance begins. Undefined where the story has no such choices.
 */
export function play(
  { document, story }: Reading,
  picks: number[],
  seed: number,
): Played | undefined {
  if (!story) return undefined;
  const faults: Diagnostic[] = [];
  const lines: Line[] = [];
  let taken: string | undefined;
  const stop = (why: string) => {
    const at = lines.at(-1)?.range;
    const { range } = fault(document, "", 1);
    faults.push({ range: at ?? range, severity: 1, source: "ink", message: why });
    // The engine is in the middle of a line, and cannot be set back.
    newest = undefined;
  };
  story.ResetState();
  story.state.storySeed = seed;
  story.onError = (said, type) => faults.push(fault(document, said, type === 2 ? 1 : 2));
  for (const pick of [undefined, ...picks]) {
    if (pick !== undefined) {
      taken = story.currentChoices[pick]?.text;
      if (taken === undefined) return undefined;
      story.ChooseChoiceIndex(pick);
    }
    const most = lines.length + LINES;
    const failed = () => faults.some((f) => f.severity === 1);
    while (story.canContinue && !failed()) {
      try {
        story.ContinueAsync(LINE_MS);
      } catch (error) {
        // An EXTERNAL function that nobody gives, say.
        stop(error instanceof Error ? error.message : String(error));
        break;
      }
      if (!story.asyncContinueComplete) stop("The story goes on from here without an end.");
      else if (lines.length === most)
        stop(`The story has told ${LINES} lines without a choice or an end.`);
      else {
        const line = told(story);
        if (line) lines.push(line);
      }
    }
    if (failed()) break;
  }
  return {
    ...{ lines, faults, choices: story.currentChoices.map(({ text }) => text) },
    ...(taken === undefined ? {} : { taken }),
    value: (name) => story.variablesState.$(name),
  };
}
