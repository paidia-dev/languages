/** The worker one run of MiniZinc has to itself: minizinc.wasm's command (playground.cpp). */
import createMiniZinc from "minizinc-glue";
import { type Program, serveCommand } from "../command-worker.ts";
import { objectAt } from "./dzn.ts";
import { FLAT, MAX_FLAT, MAX_NAMED, type Message, Unbounded, WHOLE } from "./stream.ts";

interface MiniZinc extends Program {
  callMain(argv: string[]): number;
}

let solutions = 0;
/**
 * The last solution, once they are counted, with the statistics after it, and the number of those
 * before it not yet told.
 */
let last: Message | undefined;
let statistics: Message | undefined;
let counted = 0;
let told = 0;

function rest(): Message[] {
  if (!last) return [];
  const all: Message[] = [{ type: "more", solutions: counted }, last];
  if (statistics) all.push(statistics);
  last = undefined;
  statistics = undefined;
  counted = 0;
  return all;
}

/**
 * Leaves out solutions nobody could read, and counts them. A search for the best one may find
 * thousands too: over floats, each better by almost nothing.
 */
function thin(event: unknown, line: string): unknown[] {
  const message = event as Message;
  if (message.type === "solution" && message.output.json !== undefined)
    // A quote inside a string has a backslash before it.
    message.output.json = objectAt(line, line.indexOf('"json": {') + '"json": '.length);
  // A solver may tell its statistics after each solution: they count on, so the last ones do.
  if (message.type === "statistics" && last) {
    statistics = message;
    return [];
  }
  // The status comes after the last solution.
  if (message.type !== "solution") return [...rest(), message];
  if (++solutions <= WHOLE) return [message];
  if (last) counted++;
  last = message;
  if (performance.now() - told < 1000) return [];
  told = performance.now();
  return rest();
}

serveCommand<MiniZinc>({
  create: createMiniZinc,
  options: () => ({ thisProgram: "minizinc" }),
  enough: Number.POSITIVE_INFINITY,
  event: thin,
  run(program, { argv }, report) {
    const { FS } = program;
    const device = FS.makedev(64, 0);
    const decoder = new TextDecoder();
    let left = MAX_FLAT + 1;
    const unbounded = new Unbounded();
    let named = 0;
    FS.registerDevice(device, {
      open: (stream) => {
        stream.seekable = false;
      },
      close: () => {},
      write(_, buffer, offset, length) {
        if (left <= 0 && named > MAX_NAMED) return length;
        const text = decoder.decode(buffer.subarray(offset, offset + length), { stream: true });
        if (left > 0) report({ type: "flat", text: text.slice(0, left) } satisfies Message);
        left -= text.length;
        for (const name of unbounded.read(text))
          if (named++ <= MAX_NAMED) report({ type: "unbounded", name } satisfies Message);
        return length;
      },
    });
    FS.mkdev(FLAT, device);
    const began = performance.now();
    const status = program.callMain(argv);
    for (const message of rest()) report(message);
    report({ type: "end", time: performance.now() - began } satisfies Message);
    return status;
  },
});
