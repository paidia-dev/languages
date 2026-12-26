/**
 * What the checks of the languages' `check` outputs share (docs/plan.md L67): a program and its tests
 * run in a built package, and what they gave is compared as text. The conformance kit holds the
 * example "Tests" to the rest: its verdicts, none without tests, and not passed without the code.
 */
import { itemsToText, type StartOptions, startPackage } from "@paidia/core/conformance";

export interface Case {
  name: string;
  code: string;
  tests: string;
  /** Hidden code before the reader's, on lines of its own that end with a newline. */
  setup?: string;
  /** The files beside the code. */
  files?: { name: string; text: string }[];
  /**
   * The status or `timeout`, then a line for each verdict (`ok name`, `FAIL name: message`), then one
   * for each place in the code (`at 2:5 message`, counted from 1 at the reader's first line).
   */
  gives: string | RegExp;
  /** The limit of each test, for one that never ends. */
  timeoutMs?: number;
}

interface Place {
  range: { start: { line: number; character: number } };
  message: string;
}

/**
 * Runs the cases one after the other on each variant, or on a remote (tests/remote.ts), and ends the process: 0 if each gave what it says.
 */
export async function checkTests(
  dir: string | undefined,
  extension: string,
  cases: Case[],
  { variants = [0], remote }: { variants?: number[]; remote?: StartOptions["remote"] } = {},
) {
  if (!dir) throw new Error("usage: tests.check.ts <package-dir>");
  let failed = 0;
  for (const variant of variants) {
    if (variants.length > 1) console.log(`variant ${variant}`);
    failed += await failing(dir, extension, cases, remote ? { remote } : { variant });
  }
  process.exit(failed === 0 ? 0 : 1);
}

/** How many of the cases did not give what they say. */
async function failing(dir: string, extension: string, cases: Case[], where: StartOptions) {
  const pkg = await startPackage(dir, { roles: ["outputs"], ...where });
  let failed = 0;
  for (const [
    index,
    { name, code, tests, setup = "", files = [], gives, timeoutMs },
  ] of cases.entries()) {
    const text = `${setup}${code}`;
    const firstLine = setup.split("\n").length - 1;
    const context = { firstLine, codeStart: setup.length, afterLength: 0, files };
    const uri = pkg.open(text, { uri: `playground:///check/${index}${extension}`, context });
    const shown: { id?: string | undefined; kind: string; data?: unknown }[] = [];
    const began = performance.now();
    const status = await pkg
      .produce(
        { output: "check", textDocument: { uri }, trigger: "run", tests },
        { timeoutMs: timeoutMs ?? 120_000, onItems: (items) => shown.push(...items) },
      )
      .then(
        (produced) => {
          // Those of the answer come after the ones that were streamed.
          shown.splice(0, shown.length, ...produced.items);
          return produced.status as string;
        },
        // `timeout`, or what the worker failed with.
        (error: { code?: unknown; message?: string }) =>
          typeof error.code === "string" ? error.code : String(error.message),
      );
    const took = Math.round(performance.now() - began);
    // An item with the `id` of an earlier one takes its place.
    const items = shown.filter((i, at) => !i.id || !shown.slice(at + 1).some((j) => j.id === i.id));
    const lines = items.flatMap(({ kind, data }) => {
      if (kind.includes("verdicts")) return itemsToText([{ kind, data }]).trimEnd();
      if (kind.includes("diagnostics"))
        return (data as Place[]).map(
          ({ range: { start }, message }) =>
            `at ${start.line + 1 - firstLine}:${start.character + 1} ${message}`,
        );
      return [`${kind} ${JSON.stringify(data)}`];
    });
    const got = [status, ...lines].join("\n");
    const right = typeof gives === "string" ? got === gives : gives.test(got);
    if (!right) failed++;
    console.log(`${right ? "ok  " : "FAIL"} ${name} (${took} ms)${right ? "" : `\n${got}`}`);
    pkg.notify("textDocument/didClose", { textDocument: { uri } });
  }
  await pkg.close();
  return failed;
}
