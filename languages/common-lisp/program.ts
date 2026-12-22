/**
 * The worker a program runs in. Each run has one of its own (./execute.ts), which starts ECL and
 * ends with the run: whatever the program redefines, fills or never ends, no other run sees.
 */
import { printer } from "../print.ts";
import { type Ecl, type Ending, type Files, startEcl } from "./ecl.ts";
import type { Item } from "@paidia/protocol";

/** What the worker is sent: first what it starts with, then one call of the driver. */
export type Order = { start: Files } | { call: string; request: string };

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
}

/** What it sends: items as they come, then how the call ended. */
export type Said = { items: Item[] } | { end: End };

const scope = globalThis as unknown as EventTarget & { postMessage(said: Said): void };

let ecl: Promise<Ecl> | undefined;
let end: End = {};
/** Whether something was printed since the form that is evaluated began. */
let printed = false;

const send = (items: Item[]) => scope.postMessage({ items });
const { print, flush } = printer(send);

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
    flush();
    const lines = text.split("\0").map((value) =>
      // A string's own lines stay as they are.
      value.startsWith('"') ? `=> ${value}\n` : `=> ${value.replaceAll("\n", "\n   ")}\n`,
    );
    send([{ kind: "text/plain", data: lines.join("") }]);
  },
  // `nil', or what a function printed: no news after something was printed.
  echo: (text) => {
    if (!printed) TOLD["value"]?.(text);
  },
  code: (text) => send([{ kind: "application/vnd.playground.code+json", data: { text } }]),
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
    });
    return;
  }
  const ending = await (await ecl)?.call(order.call, order.request);
  flush();
  scope.postMessage({ end: { ...end, ...(ending ? { ending } : {}) } });
});
