/** The script of a program's worker (./execute.ts), which takes one job. `dotnet.js` follows it there. */
import { type Job, runProgram, type Said } from "./program.ts";

const scope = globalThis as unknown as EventTarget & {
  postMessage(said: Said): void;
};

const say = (said: Said) => scope.postMessage(said);
scope.addEventListener("message", (event) => {
  runProgram((event as MessageEvent<Job>).data, say).then(say, (error) =>
    say({ failed: String(error) }),
  );
});
