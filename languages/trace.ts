/**
 * The steps of a run as the item that shows them (the framework's D198). Each has what ran, the state after it (the
 * framework's D256) and what it printed. `Recorder` is for a language whose interpreter says where it is; steps.ts,
 * for the assembly languages, makes its own steps and takes the items from here.
 */
import {
  type Item,
  MAX_STEP_ITEMS,
  MAX_STEP_TITLE_LENGTH,
  MAX_TRACE_STEPS,
  type Range,
  STATE_KIND,
  type State,
  type StateCell,
  type StateGroup,
  TRACE_KIND,
} from "@paidia/protocol";
import { type TextDocument, type TraceStep, traceItem } from "@paidia/worker";

type StepItem = TraceStep["items"][number];

export interface Printed {
  stream: "stdout" | "stderr";
  text: string;
}

/** The characters that are shown of what a step prints. */
const MAX_PRINTED = 1000;

/** A text of at most so many characters. */
export const cut = (text: string, most: number): string =>
  text.length > most ? `${text.slice(0, most - 1)}…` : text;

export const plain = (data: string): StepItem => ({ kind: "text/plain", data });

/** What a step printed, in quotes: often it is a space or a line feed. */
export const printedItems = (printed: readonly Printed[]): StepItem[] =>
  (["stdout", "stderr"] as const).flatMap((stream) => {
    const text = printed.map((one) => (one.stream === stream ? one.text : "")).join("");
    if (!text) return [];
    const shown = JSON.stringify(text.slice(0, MAX_PRINTED));
    const more = text.length > MAX_PRINTED ? " and more" : "";
    return [plain(`Prints ${shown}${more}${stream === "stderr" ? " to the errors" : ""}.`)];
  });

/** What a step changed, a line for each cell. */
const changes = ({ groups }: State): string =>
  groups
    .flatMap(({ cells }) => cells)
    .filter(({ was }) => was !== undefined)
    .map(({ name, value, was, note }) => {
      const now = `${name ? `${name}: ` : ""}${value}${note ? ` (${note})` : ""}`;
      return `${now}, ${was === null ? "new" : `was ${was}`}`;
    })
    .join("\n");

/** The state after a step. `kinds` are those that the page shows: one from before this kind gets the changes as text. */
export function stateItems(state: State, kinds: readonly string[]): StepItem[] {
  if (kinds.includes(STATE_KIND))
    return state.groups.length > 0 ? [{ kind: STATE_KIND, data: state }] : [];
  const text = changes(state);
  return text ? [plain(text)] : [];
}

/**
 * Whether a line, from 0, is the reader's own. What runs in a hidden one is a part of the step that led there, and
 * what stands there is no step.
 */
export function ownLines({ text, firstLine, codeEnd }: TextDocument): (line: number) => boolean {
  const last = text.slice(0, codeEnd).split("\n").length - 1;
  return (line) => line >= firstLine && line <= last;
}

/** What runs next. */
export interface Place {
  /** The line or the word; it may be filled in later. */
  title: string;
  range?: Range | undefined;
  /** Whether it only orders the text, as a definition does: it is no step unless it changes or prints something. */
  isQuiet?: boolean;
}

interface Kept {
  place: Place;
  groups: StateGroup[];
  printed: Printed[];
  items: StepItem[];
}

/** The state as it was already. */
const unchanged = (groups: readonly StateGroup[]): StateGroup[] =>
  groups.map((group) => ({ ...group, cells: group.cells.map(({ was: _, ...cell }) => cell) }));

/** So many places are looked at: a loop of quiet ones has no steps, and no end. */
const MAX_PLACES = 100_000;

/**
 * The steps of a program. The interpreter calls `at` each time that it comes to a place, and stops the program there
 * once `isFull`. A program that ends by itself is at no place then; else the last place is where it failed.
 */
export class Recorder {
  readonly #steps: Kept[] = [];
  #running: Kept | undefined;
  /** The state that was told last. */
  #groups: StateGroup[] = [];
  #places = 0;

  /** Whether the trace has no room for another step. */
  get isFull(): boolean {
    return this.#steps.length >= MAX_TRACE_STEPS || this.#places >= MAX_PLACES;
  }

  /**
   * The program is at `place`, and what ran before it left `groups`, whose cells say what changed. Without a place
   * nothing runs until the next call.
   */
  at(place: Place | undefined, groups: StateGroup[]): void {
    this.#places++;
    const ran = this.#running;
    this.#running = place && { place, groups: [], printed: [], items: [] };
    this.#groups = groups;
    if (!ran || this.isFull) return;
    ran.groups = groups;
    const isChanged = groups.some(({ cells }) => cells.some(({ was }) => was !== undefined));
    if (!ran.place.isQuiet || isChanged || ran.printed.length > 0 || ran.items.length > 0)
      this.#steps.push(ran);
  }

  /** What runs, or else ran last, printed this. */
  print(stream: Printed["stream"], text: string): void {
    if (text) this.#latest?.printed.push({ stream, text });
  }

  /** It showed this, such as a picture. */
  show(item: StepItem): void {
    this.#latest?.items.push(item);
  }

  get #latest(): Kept | undefined {
    return this.#running ?? this.#steps.at(-1);
  }

  /**
   * The output. `said`, what there is to say of the program's end, stands under the last step. `kinds` are those that
   * the page shows.
   */
  items(said: readonly Item[], kinds: readonly string[]): Item[] {
    const end = said.flatMap(({ kind, data }) => (kind === "text/x-ansi" ? [{ kind, data }] : []));
    const { isFull } = this;
    if (this.#running && !isFull)
      this.#steps.push({ ...this.#running, groups: unchanged(this.#groups) });
    this.#running = undefined;
    const steps = this.#steps.map(({ place: { title, range }, groups, printed, items }) => ({
      title: cut(title, MAX_STEP_TITLE_LENGTH),
      ...(range ? { range } : {}),
      items: [...stateItems({ groups }, kinds), ...printedItems(printed), ...items].slice(
        0,
        MAX_STEP_ITEMS - end.length,
      ),
    }));
    if (steps.length === 0) return end;
    steps.at(-1)?.items.push(...end);
    return [traceItem(steps, isFull)];
  }
}

/** What a trace holds, for the checks. */
export interface TraceData {
  steps: TraceStep[];
  more?: boolean;
}

/** The trace among the items of an output, for the checks. */
export const traceOf = (items: readonly Item[]): TraceData =>
  (items.find(({ kind }) => kind === TRACE_KIND)?.data as TraceData | undefined) ?? { steps: [] };

/** The cells of a step's state, for the checks. */
export const cellsOf = ({ items }: TraceStep): StateCell[] =>
  items
    .flatMap(({ kind, data }) => (kind === STATE_KIND ? (data as State).groups : []))
    .flatMap(({ cells }) => cells);

/** A step in one line, for the checks. Of the state only what changed. */
export const stepText = ({ title, items }: TraceStep): string =>
  [
    title,
    ...items.map(({ kind, data }) => {
      if (kind === STATE_KIND) return changes(data as State).replaceAll("\n", " | ");
      return typeof data === "string" ? data : (data as { text: string }).text;
    }),
  ]
    .filter(Boolean)
    .join(" | ");
