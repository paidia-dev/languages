/**
 * The worker that one run checks its signature in. It ends with the run (./check.ts), on Stop too:
 * nothing can interrupt Twelf inside one declaration, and a query may search for ever.
 */
import { gather } from "../gather.ts";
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

const scope = globalThis as unknown as EventTarget & { postMessage(said: Said): void };

const messages = gather<Message>((all) => scope.postMessage({ messages: all }));

scope.addEventListener(
  "message",
  async (event) => {
    const { module, text, hidden } = (event as MessageEvent<Job>).data;
    const end = await run(module, "check", text, messages.add, hidden);
    messages.flush();
    scope.postMessage({ end });
  },
  { once: true },
);
