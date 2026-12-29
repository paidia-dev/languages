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
  type StateGroup,
} from "@paidia/protocol";
import { type TraceStep, traceItem } from "@paidia/worker";

type StepItem = TraceStep["items"][number];

export interface Printed {
  stream: "stdout" | "stderr";
  text: string;
}

/** The characters that are shown of what a step prints. */
const MAX_PRINTED = 1000;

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

/** So many places are looked at: a loop of quiet ones has no steps, and no end. */
const MAX_PLACES = 100_000;

/**
 * The steps of a program. The interpreter calls `at` each time that it comes to a place, and stops the program there
 * once `isFull`.
 */
export class Recorder {
  readonly #steps: Kept[] = [];
  #running: Kept | undefined;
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
    if (!ran || this.isFull) return;
    ran.groups = groups;
    const isChanged = groups.some(({ cells }) => cells.some(({ was }) => was !== undefined));
    if (!ran.place.isQuiet || isChanged || ran.printed.length > 0 || ran.items.length > 0)
      this.#steps.push(ran);
  }

  /** What runs printed this. */
  print(stream: Printed["stream"], text: string): void {
    if (text) this.#running?.printed.push({ stream, text });
  }

  /** What runs showed this, such as a picture. */
  show(item: StepItem): void {
    this.#running?.items.push(item);
  }

  /**
   * The output. `said`, what there is to say of the program's end, stands under the last step. `more`: the program
   * was not run to its end. `kinds` are those that the page shows.
   */
  items(said: readonly Item[], more: boolean, kinds: readonly string[]): Item[] {
    const end = said.flatMap(({ kind, data }) => (kind === "text/x-ansi" ? [{ kind, data }] : []));
    const steps = this.#steps.map(({ place: { title, range }, groups, printed, items }) => ({
      title:
        title.length > MAX_STEP_TITLE_LENGTH
          ? `${title.slice(0, MAX_STEP_TITLE_LENGTH - 1)}…`
          : title,
      ...(range ? { range } : {}),
      items: [...stateItems({ groups }, kinds), ...printedItems(printed), ...items].slice(
        0,
        MAX_STEP_ITEMS - end.length,
      ),
    }));
    if (steps.length === 0) return end;
    steps.at(-1)?.items.push(...end);
    return [traceItem(steps, more)];
  }
}

/** What a trace holds, for the checks. */
export interface TraceData {
  steps: TraceStep[];
  more?: boolean;
}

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
