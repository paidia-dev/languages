/**
 * The steps of an assembly program as a trace (the framework's D198), for ARM, RISC-V and MIPS: each
 * with its statement, and what it changed in the registers, the flags and the memory, printed or
 * jumped to. The first `MAX_TRACE_STEPS` are kept, and no more are run.
 */
import { type Item, MAX_TRACE_STEPS, type Range } from "@paidia/protocol";
import { type TraceStep, traceItem } from "@paidia/worker";

type Cell = string | number | null;
/** A register, a flag or a place in the memory, and its value in hexadecimal if it has one. */
export type Change = [name: string, before: Cell, after: Cell, hexadecimal: Cell];

export interface Printed {
  stream: "stdout" | "stderr";
  text: string;
}

export interface Step {
  /** Its statement, as the program has it. */
  title: string;
  /** Where that is, in the reader's code. */
  range?: Range | undefined;
  changes: Change[];
  printed?: readonly Printed[];
  /** Where the program goes on, if that is not the next instruction. */
  next?: string | undefined;
}

/** A call can read a long text into the memory. */
const MAX_CHANGES = 64;
const MAX_TITLE = 100;

/** What a trace holds, for the checks. */
export interface TraceData {
  steps: TraceStep[];
  more?: boolean;
}

/** A step in one line, for the checks. */
export const stepText = ({ title, items }: TraceStep): string =>
  [
    title,
    ...items.flatMap(({ data }) => {
      if (typeof data === "string") return [data];
      const { rows, text } = data as { rows?: Cell[][]; text?: string };
      return rows ? rows.map((row) => row.join(" ")) : [text ?? ""];
    }),
  ].join(" | ");

const plain = (data: string): TraceStep["items"][number] => ({ kind: "text/plain", data });

export class Steps {
  readonly #steps: TraceStep[] = [];

  get full(): boolean {
    return this.#steps.length === MAX_TRACE_STEPS;
  }

  add({ title, range, changes, printed = [], next }: Step) {
    const items: TraceStep["items"] = [];
    if (changes.length > 0)
      items.push({
        kind: "application/vnd.playground.table+json",
        data: {
          columns: ["Changed", "Before", "After", "Hexadecimal"],
          rows: changes.slice(0, MAX_CHANGES),
        },
      });
    if (changes.length > MAX_CHANGES)
      items.push(plain(`and ${changes.length - MAX_CHANGES} more places`));
    for (const stream of ["stdout", "stderr"] as const) {
      const text = printed.map((one) => (one.stream === stream ? one.text : "")).join("");
      // In quotes: often it is a space or a line feed.
      if (text)
        items.push(
          plain(`Prints ${JSON.stringify(text)}${stream === "stderr" ? " to the errors" : ""}.`),
        );
    }
    if (next) items.push(plain(`Goes on at ${next}.`));
    this.#steps.push({ title: title.slice(0, MAX_TITLE), ...(range ? { range } : {}), items });
  }

  /** What is said of the program's end stands under its last step. */
  end(said: readonly Item[]) {
    const items = said.flatMap(({ kind, data }) =>
      kind === "text/x-ansi" ? [{ kind, data }] : [],
    );
    const last = this.#steps.at(-1);
    if (last)
      last.items = [...last.items, ...(items.length > 0 ? items : [plain("The program ends.")])];
  }

  /** The output; `more` if the program was not run to its end. */
  items(more: boolean): Item[] {
    const steps = this.#steps.map((step) =>
      step.items.length > 0 ? step : { ...step, items: [plain("Nothing changes.")] },
    );
    return steps.length === 0 ? [] : [traceItem(steps, more)];
  }
}
