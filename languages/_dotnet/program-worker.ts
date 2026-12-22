/** The script of a program's worker (./execute.ts), which takes one job. `dotnet.js` follows it there. */
import { type Job, runProgram, type Said } from "./program.ts";

const scope = globalThis as unknown as EventTarget & {
  postMessage(said: Said): void;
  importScripts?: unknown;
};

// The conformance kit starts this worker in Node.js; .NET's loader is to find a browser's worker.
Reflect.deleteProperty(globalThis, "process");
scope.importScripts ??= () => undefined;

const say = (said: Said) => scope.postMessage(said);
scope.addEventListener("message", (event) => {
  runProgram((event as MessageEvent<Job>).data, say).then(say, (error) =>
    say({ failed: String(error) }),
  );
});
