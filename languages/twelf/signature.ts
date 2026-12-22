/**
 * The worker that one run checks its signature in. It ends with the run (./check.ts), on Stop too:
 * nothing can interrupt Twelf inside one declaration, and a query may search for ever.
 */
import { type End, run } from "./engine.ts";
import type { Message } from "./messages.ts";

/** What the worker is sent, once. */
export interface Job {
  module: WebAssembly.Module;
  text: string;
  /** How many of its lines are hidden from the reader. */
  hidden: number;
}

/** What it sends: what Twelf says, then how the check ended. */
export type Said = { messages: Message[] } | { end: End };

/** How many messages are sent as they come, before they are gathered. */
const SINGLY = 10_000;

const scope = globalThis as unknown as EventTarget & { postMessage(said: Said): void };

let messages: Message[] = [];
let count = 0;
let sent = 0;
const flush = () => {
  if (messages.length > 0) scope.postMessage({ messages });
  messages = [];
  sent = performance.now();
};

scope.addEventListener(
  "message",
  async (event) => {
    const { module, text, hidden } = (event as MessageEvent<Job>).data;
    const said = (message: Message) => {
      messages.push(message);
      if (count++ < SINGLY || performance.now() - sent > 40) flush();
    };
    const end = await run(module, "check", text, said, hidden);
    flush();
    scope.postMessage({ end });
  },
  { once: true },
);
