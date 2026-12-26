/**
 * The verdicts of `zig test`, from what the runner of Zig's library writes to its standard error:
 *
 *   1/2 main.test.adds...OK
 *   2/2 main.test.fails...expected 3, found 4
 *   FAIL (TestExpectedEqual)
 *   main.zig:9:5: in main.test.fails
 *   1 passed; 0 skipped; 1 failed.
 *
 * What a test prints stands between its name and its verdict, and what the runner finds after it (a
 * trace, memory that was not given back) before the next name.
 */

import type { Verdict } from "../checks.ts";

const NAME = /^(\d+)\/(\d+) (.*?)\.\.\./;
const SUMMARY = /^(?:All \d+ tests passed\.|\d+ passed; \d+ skipped; \d+ failed\.)$/m;
const RESULT = /(OK|SKIP|FAIL \((.*)\))\n/g;

/** A test's name as the code has it: `main.test.adds`, `main.decltest.add`, `lib.shapes.test.area`. */
export function testName(name: string): string {
  const [, file = "", own = ""] = /^(.*?)\.(?:decl)?(?:test\.)(.*)$/s.exec(name) ?? [];
  if (own === "") return name.replace(/^main\./, "");
  return file === "main" ? own : `${file}: ${own}`;
}

/** A test that ran, or runs: what it printed, and its verdict once it has one. */
function judge(
  name: string,
  text: string,
  running: boolean,
): { verdict: Verdict; printed: string } {
  const results = [...text.matchAll(RESULT)];
  // The test may have printed such a line itself: the runner's is the last.
  const result = results.at(-1);
  if (!result) {
    const message = running ? "still running" : text.trim() || "the program ended here";
    return { verdict: { name, ok: false, message }, printed: "" };
  }
  const before = text.slice(0, result.index);
  // A page's program cannot say where memory that is lost was taken.
  const after = text
    .slice(result.index + result[0].length)
    .replaceAll(/ allocated at: *\n\(empty stack trace\)\n/g, "\n")
    .trim();
  const [, word = "", error] = result;
  // `error.SkipZigTest` may come from the reader's function: the test has failed, as nothing says whose it is.
  if (word === "SKIP") return { verdict: { name, ok: false, message: "skipped" }, printed: before };
  if (error === undefined)
    return after === ""
      ? { verdict: { name, ok: true }, printed: before }
      : { verdict: { name, ok: false, message: after }, printed: before };
  const message = [before.trim(), `error.${error}`, after].filter((part) => part !== "").join("\n");
  return { verdict: { name, ok: false, message }, printed: "" };
}

export interface Report {
  /** The tests that have ended, and the one that runs or ended the program. */
  verdicts: Verdict[];
  /** What tests that passed printed. */
  printed: string;
  /** How many tests there are, and how many of them did not begin. */
  total: number;
  left: number;
}

/** Reads what the runner has written so far; `ended` once the program has. */
export function report(output: string, ended: boolean): Report {
  const found: Report = { verdicts: [], printed: "", total: 0, left: 0 };
  let rest = output.replaceAll("\r", "");
  for (let index = 1; ; index++) {
    const [head = "", at, total, name = ""] = NAME.exec(rest) ?? [];
    if (Number(at) !== index) break;
    found.total = Number(total);
    const text = rest.slice(head.length);
    // The next one begins a line; the last one ends at the summary.
    const next =
      index < found.total
        ? text.indexOf(`\n${index + 1}/${total} `) + 1
        : (SUMMARY.exec(text)?.index ?? 0);
    const own = next > 0 ? text.slice(0, next) : text;
    const { verdict, printed } = judge(testName(name), own, next === 0 && !ended);
    found.verdicts.push(verdict);
    found.printed += printed;
    if (next === 0) break;
    rest = text.slice(next);
  }
  found.left = found.total - found.verdicts.length;
  return found;
}
