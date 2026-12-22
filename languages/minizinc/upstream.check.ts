/**
 * Runs MiniZinc's own tests through this package: each model must give a result that the test calls
 * right. Run by the `minizinc-upstream` check, under Node.js in the world the sandbox frame gives a
 * worker:
 *
 *   node languages/minizinc/upstream.check.ts <package-dir> <tests.json> [every]
 *
 * `tests.json` is made by modules/languages/_minizinc/tests.py, which says what it leaves out. Each
 * test runs with one of the solvers it names, in turn; `every` runs it with all of them.
 *
 * A test names some of its right solutions. Another one is right if MiniZinc, given its values as
 * data, finds it so, with an objective that the test names. A model that the solver inside this
 * package refuses in plain words is counted, not wrong: the tests' Gecode is Gecode's own command,
 * which has more constraints than the one inside MiniZinc.
 */
import { readFileSync } from "node:fs";
import { startPackage } from "@paidia/core/conformance";
import { WHOLE } from "./stream.ts";

interface Expected {
  kind: "Result" | "Error";
  status?: string;
  solution?: unknown;
  message?: string;
  regex?: string;
}
interface Test {
  name: string;
  text: string;
  data: string;
  solvers: string[];
  argv: string[];
  expected: Expected[];
}
type Values = Record<string, unknown>;
interface Got {
  status: string;
  solutions: Values[];
  errors: string[];
}

const [dir, file, every] = process.argv.slice(2);
if (!dir || !file) throw new Error("usage: upstream.check.ts <package-dir> <tests.json> [every]");
const tests = JSON.parse(readFileSync(file, "utf8")) as Test[];
const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

async function solve(test: Test, solver: string, uri: string): Promise<Got> {
  pkg.open(test.text, { uri });
  // As MiniZinc's driver for Python asks, for which the tests are written.
  const argv = ["--json-stream", "--output-mode", "json", "--output-objective"];
  argv.push("--output-output-item");
  const { items, status } = await pkg.produce(
    {
      output: "run",
      textDocument: { uri },
      trigger: "run",
      stdin: test.data,
      argv: [...argv, "--solver", solver, ...test.argv],
    },
    { timeoutMs: 120_000 },
  );
  const text = (stream: string) =>
    items
      .flatMap((i) =>
        i.kind === "text/x-ansi" ? [i.data as { stream: string; text: string }] : [],
      )
      .filter((d) => d.stream === stream)
      .map((d) => d.text)
      .join("");
  const got: Got = { status: "", solutions: [], errors: [] };
  for (const line of text("stdout").split("\n")) {
    if (!line.startsWith("{")) continue;
    const message = JSON.parse(line);
    if (message.type === "solution") {
      // The driver's names for the text of the output items and for the objective.
      const { _output, _objective, ...values } = message.output.json ?? {};
      if (_output !== undefined) values._output_item = _output;
      if (_objective !== undefined) values.objective ??= _objective;
      got.solutions.push(values);
    }
    if (message.type === "status") got.status = message.status;
    if (message.type === "error") got.errors.push(message.message);
  }
  if (status === "error" && got.errors.length === 0) got.errors.push(text("stderr"));
  // As MiniZinc's driver for Python names it.
  if (got.status === "" && got.solutions.length > 0) got.status = "SATISFIED";
  return got;
}

const isObject = (value: unknown): value is Values =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The elements of a set, which MiniZinc writes as ranges and single values. */
function elements(set: unknown[]): string[] {
  const all = set.flatMap((item) => {
    const [first, last] = Array.isArray(item) ? item : [];
    if (!Number.isInteger(first) || !Number.isInteger(last)) return [plain(item)];
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  });
  return all.map((value) => JSON.stringify(value)).sort();
}

/** An enum's value by its name, as the tests write it. */
const plain = (value: unknown): unknown =>
  isObject(value) && typeof value["e"] === "string" && Object.keys(value).length === 1
    ? value["e"]
    : value;

/** Whether a value is the one a test wants. */
function same(want: unknown, given: unknown): boolean {
  const got = plain(given);
  if (Array.isArray(want))
    return (
      Array.isArray(got) && got.length === want.length && want.every((w, i) => same(w, got[i]))
    );
  if (!isObject(want)) {
    if (typeof want === "number" && typeof got === "number")
      return Math.abs(want - got) <= 1e-9 * Math.max(1, Math.abs(want));
    return want === got;
  }
  if ("approx" in want) return Math.abs(Number(got) - Number(want["approx"])) <= 1e-6;
  if ("trim" in want) return String(want["trim"]).trim() === String(got).trim();
  if ("set" in want) {
    const items = isObject(got) ? got["set"] : undefined;
    if (!Array.isArray(items)) return false;
    return elements(want["set"] as unknown[]).join() === elements(items).join();
  }
  if ("unordered" in want) {
    const left = Array.isArray(got) ? [...got] : [];
    const right = want["unordered"] as unknown[];
    return left.length === right.length && right.every((w) => remove(left, w));
  }
  return isObject(got) && Object.entries(want).every(([name, w]) => same(w, got[name]));
}
function remove(from: unknown[], want: unknown): boolean {
  const at = from.findIndex((value) => same(want, value));
  if (at >= 0) from.splice(at, 1);
  return at >= 0;
}

/** Whether a solution has the values a test names; it may have more. */
const holds = (want: Values, got: Values) =>
  Object.entries(want).every(([name, value]) => same(value, got[name]));

function right(want: Expected, got: Got, all: boolean): boolean {
  if (want.kind === "Error") {
    const [message = ""] = got.errors;
    if (got.errors.length === 0) return false;
    if (want.message !== undefined) return want.message === message;
    if (want.regex === ".*stack overflow.*" && message.includes("nested too deeply")) return true;
    return want.regex === undefined || new RegExp(`^(?:${want.regex})`, "ms").test(message);
  }
  if (got.errors.length > 0) return false;
  if (want.status !== undefined && want.status !== got.status) return false;
  const { solution } = want;
  if (solution === undefined || solution === null) return true;
  if (!Array.isArray(solution)) {
    if (Object.keys(solution).length === 0) return true;
    const last = got.solutions.at(-1);
    return last !== undefined && !all && holds(solution as Values, last);
  }
  return (
    solution.length === got.solutions.length &&
    got.solutions.every((found) => solution.some((one) => holds(one, found)))
  );
}

/** Whether the last solution, given as data, solves the model as well as one that the test names. */
async function another(test: Test, solver: string, got: Got, uri: string): Promise<boolean> {
  const { objective, _output_item, ...values } = got.solutions.at(-1) ?? {};
  if (got.solutions.length === 0 || test.data !== "" || test.argv.includes("-a")) return false;
  if (!test.expected.some(({ status = got.status }) => status === got.status)) return false;
  const named = test.expected.flatMap(({ solution }) => (isObject(solution) ? [solution] : []));
  // A test of the output alone has one right text.
  if (named.every((s) => Object.keys(s).join() === "_output_item")) return false;
  if (objective !== undefined && !named.some((s) => same(s["objective"] ?? s["obj"], objective)))
    return false;
  const data = JSON.stringify(values);
  return (await solve({ ...test, data }, solver, uri)).solutions.length > 0;
}

/** Tests that the Gecode inside MiniZinc does not pass, with the solver's name. */
const APART: Record<string, string> = {
  "unit/globals/roots/test_roots.mzn":
    "MiniZinc's library for it takes the maximum of an empty set, and says so",
  "unit/types/tuple_if_then_else.mzn": "its variables have no bounds, and the search does not end",
};
/** A run prints as many solutions (stream.ts), and counts the others. */
const mostly = (test: Test) =>
  test.expected.some(({ solution }) => Array.isArray(solution) && solution.length > WHOLE);

let run = 0;
let failed = 0;
let refused = 0;
let others = 0;
const jobs = tests
  .filter((test) => !mostly(test))
  .flatMap((test, i) =>
    (every ? test.solvers : [test.solvers[i % test.solvers.length] as string]).map((solver) => ({
      test,
      solver,
    })),
  )
  .filter(({ test, solver }) => solver !== "gecode" || !APART[test.name]);
async function work(id: number) {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { test, solver } = job;
    const began = performance.now();
    const uri = `playground:///check/${id}.mzn`;
    const got = await solve(test, solver, uri);
    const took = performance.now() - began;
    run++;
    if (every && took > 10_000) console.log(`slow ${test.name} ${solver}: ${Math.round(took)} ms`);
    if (test.expected.some((want) => right(want, got, test.argv.includes("-a")))) continue;
    if (/backend cannot handle constraint|Number out of limits/.test(got.errors[0] ?? "")) {
      refused++;
      if (every) console.log(`refused ${test.name} ${solver}: ${got.errors[0]?.slice(0, 200)}`);
      continue;
    }
    if (await another(test, solver, got, uri)) {
      others++;
      if (every) console.log(`another solution ${test.name} ${solver}`);
      continue;
    }
    failed++;
    console.log(
      `FAIL ${test.name} with ${solver} ${test.argv.join(" ")}\n  wanted ${JSON.stringify(test.expected).slice(0, 400)}\n  got ${JSON.stringify(got).slice(0, 600)}`,
    );
  }
}
await Promise.all([1, 2, 3, 4].map(work));

await pkg.close();
console.log(
  `${run} runs: ${others} with another right solution, ${refused} refused by the solver, ${failed} wrong`,
);
process.exit(failed === 0 && refused < 60 && run > 1000 ? 0 : 1);
