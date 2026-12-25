/**
 * The worker a program runs in. Each run has one of its own (./execute.ts), which starts ECL and
 * ends with the run: whatever the program redefines, fills or never ends, no other run sees.
 */
import { type Ecl, type Ending, type Files, startEcl } from "./ecl.ts";
import type { Item } from "@paidia/protocol";

/**
 * What the worker is sent: first what it starts with, then one call of the driver, and a line of the
 * input, null at its end, for each that it asks for.
 */
export type Order = { start: Files } | { call: string; request: string } | { line: string | null };

/** An error that nothing in the program handled. */
export interface Failure {
  message: string;
  type?: string;
  /** The functions that were being called, the innermost first. */
  calls: { name: string; standard: boolean }[];
  /** Where in the text the reader stood, if it was reading. */
  at?: number;
  /** How many calls there were when one of ECL's own stacks was full. */
  deep?: number;
}

/** How a call of the driver ended. */
export interface End {
  /** Its part, and where in that the form began that ran last, in characters. */
  part?: string;
  form?: number;
  failure?: Failure;
  /** How it ended if it did not return. */
  ending?: Ending;
  /** The function called last when the stack was full. */
  deepest?: string;
  /**
   * There if the stack was full of forms that ECL's compiler was inside of: the program's
   * macro that is there again and again, empty if there is none.
   */
  macro?: string;
}

/** What the program printed on one stream. */
interface Printed {
  stream: "stdout" | "stderr";
  text: string;
}

/**
 * What it sends: what the program prints and other items, as they come, that it waits for a line, then
 * how the call ended.
 */
export type Said = { printed: Printed[] } | { items: Item[] } | { asks: true } | { end: End };

const scope = globalThis as unknown as EventTarget & { postMessage(said: Said): void };

let ecl: Promise<Ecl> | undefined;
let end: End = {};
/** Takes the line that the program waits for. */
let answer: (line: string | null) => void = () => {};
/** Whether something was printed since the form that is evaluated began. */
let printed = false;

/**
 * So many writes are sent as they come, and one more for each `GATHER_MS`, as the `print()` of a run
 * does it, which this worker does not have; the others wait for the next that may go. A loop that prints
 * without end would else send faster than the run's worker reads, and a Stop would wait behind it all.
 */
const SINGLY = 500;
const GATHER_MS = 40;

/** What waits, in the order written: one text until the stream changes. */
let pending: Printed[] = [];
/** How many writes may go now, counted at `counted`. */
let left = SINGLY;
let counted = performance.now();
const flush = () => {
  if (pending.length > 0) scope.postMessage({ printed: pending });
  pending = [];
};
const print = (stream: Printed["stream"], text: string) => {
  const last = pending.at(-1);
  if (last?.stream === stream) last.text += text;
  else pending.push({ stream, text });
  const now = performance.now();
  left = Math.min(SINGLY, left + (now - counted) / GATHER_MS);
  counted = now;
  if (left < 1) return;
  left--;
  flush();
};
/** What is printed before it is sent first. */
const send = (said: Said) => {
  flush();
  scope.postMessage(said);
};

const failure = (): Failure => {
  end.failure ??= { message: "", calls: [] };
  return end.failure;
};

const TOLD: Record<string, (text: string) => void> = {
  part: (text) => {
    end = { part: text };
  },
  form: (text) => {
    end.form = Number(text);
    printed = false;
  },
  value: (text) => {
    const lines = text.split("\0").map((value) =>
      // A string's own lines stay as they are.
      value.startsWith('"') ? `=> ${value}\n` : `=> ${value.replaceAll("\n", "\n   ")}\n`,
    );
    send({ items: [{ kind: "text/plain", data: lines.join("") }] });
  },
  // `nil', or what a function printed: no news after something was printed.
  echo: (text) => {
    if (!printed) TOLD["value"]?.(text);
  },
  code: (text) =>
    send({ items: [{ kind: "application/vnd.playground.code+json", data: { text } }] }),
  message: (text) => {
    failure().message = text;
  },
  type: (text) => {
    failure().type = text;
  },
  call: (name) => failure().calls.push({ name, standard: false }),
  standard: (name) => failure().calls.push({ name, standard: true }),
  at: (text) => {
    failure().at = Number(text);
  },
  deep: (text) => {
    failure().deep = Number(text);
  },
  deepest: (text) => {
    end.deepest = text;
  },
  macro: (text) => {
    end.macro = text;
  },
};

scope.addEventListener("message", async (event) => {
  const order = (event as MessageEvent<Order>).data;
  if ("start" in order) {
    ecl = startEcl(order.start, {
      print: (stream, text) => {
        printed = true;
        print(stream, text);
      },
      told: (what, text) => TOLD[what]?.(text),
      waiting: flush,
      input: () => {
        send({ asks: true });
        return new Promise((resolve) => {
          answer = resolve;
        });
      },
    });
    return;
  }
  if ("line" in order) {
    answer(order.line);
    return;
  }
  const ending = await (await ecl)?.call(order.call, order.request);
  send({ end: { ...end, ...(ending ? { ending } : {}) } });
});
