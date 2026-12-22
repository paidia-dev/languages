/**
 * A program's own worker: `program.js`, after `chez.js` (./execute.ts). It gets one message, the
 * program, and answers with what it reports.
 */
import { type Program, type Report, run } from "./program.ts";

const scope = globalThis as unknown as EventTarget & { postMessage(report: Report): void };

scope.addEventListener(
  "message",
  (event) => run((event as MessageEvent<Program>).data, (report) => scope.postMessage(report)),
  { once: true },
);
