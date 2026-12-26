/**
 * Running the JavaScript Effekt's compiler writes for its `js-web` backend.
 * The program is a CommonJS script that assigns `module.exports = { main }`
 * and prints through `console.log`. It becomes an ES module that exports a
 * function of `(module, exports, console, load, setTimeout, clearTimeout, process)`,
 * imported from a `blob:` URL, which the frame's `script-src` allows without
 * `'unsafe-eval'`. The function gets a console of its own, which is where the
 * standard library's `println` writes, and timers of its own (../timers.ts),
 * which `sleep` and `spawn` of `io` set. Its `process` holds no arguments: the module
 * `args` reads `process.argv` on the web too.
 */

import { programTimers } from "../timers.ts";

/**
 * Evaluates `program` and calls its `main`, and waits for the timers it sets;
 * `print` receives what it prints, a line at a time, newline included. A
 * runtime error rejects, and so does `signal` while the program waits.
 */
export async function evaluate(
  program: string,
  print: (text: string) => void,
  signal: AbortSignal,
): Promise<void> {
  const text = `export default function (module, exports, console, load, setTimeout, clearTimeout, process) {\n${program}\n}\n//# sourceURL=effekt:///program.js`;
  const url = URL.createObjectURL(new Blob([text], { type: "text/javascript" }));

  const write = (...parts: unknown[]) => print(`${parts.map(String).join(" ")}\n`);
  const console = { log: write, info: write, warn: write, error: write, debug: write };
  const load = (path: string): never => {
    throw new Error(`the program loads a module of its own: ${path}`);
  };
  const timers = programTimers(signal);
  try {
    const imported = (await import(/* @vite-ignore */ url)) as {
      default(...scope: unknown[]): void;
    };
    const module = { exports: {} as { main?: () => unknown } };
    const { setTimeout, clearTimeout } = timers;
    // `commandLineArgs()` leaves out the first, the program's name.
    const process = { argv: ["program"] };
    imported.default(module, module.exports, console, load, setTimeout, clearTimeout, process);
    if (typeof module.exports.main !== "function") throw new Error("the program has no `main'");
    module.exports.main();
    await timers.over();
  } finally {
    timers.stop();
    URL.revokeObjectURL(url);
  }
}
