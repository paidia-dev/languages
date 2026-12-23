/**
 * The `check` output of the JavaScript and TypeScript packages (docs/plan.md L67): the page's tests, as
 * Node.js's own test runner takes them. No browser has `node:test` and `node:assert`, so ours stand in
 * for them: `test` and `it`, `describe` and `suite`, `skip` of each, and ./assert.ts.
 *
 * The program and its tests are one module: the program, then the tests in a block, with their imports
 * as `await import(…)`. So the tests see every name of the program, exported or not, and the program
 * none of theirs. A test begins when the one before has ended; what it leaves running is not waited for.
 *
 * What fails in the program is a diagnostic at its line, found through the source map; what keeps the
 * tests from running is a verdict under the name of their file.
 */
import type { Item } from "@paidia/protocol";
import type { Diagnostic, ProduceContext } from "@paidia/worker";
import { Checks, testsOf } from "../checks.ts";
import { AssertionError, assert, strict } from "./assert.ts";
import { type Failure, perform, type Running } from "./execute.ts";
import { inspect } from "./inspect.ts";
import type { Import, SiteModules } from "./library.ts";
import { type Position, positionIn, shifted } from "./positions.ts";

/** A text as JavaScript, its syntax errors, and where each of its places came from. */
export interface Transpiled {
  js: string;
  diagnostics: Diagnostic[];
  /** The source map, as JSON. */
  map: string | undefined;
}

/** What a compiler wrote, without its last line: the name of a map that is no file here. */
export const withoutMap = (js: string): string => js.replace(/\/\/# sourceMappingURL=.*\n?$/, "");

/** What the two packages do differently. */
export interface Language {
  /** The name of the tests' file, for what keeps them from running. */
  tests: string;
  transpile(code: string): Transpiled;
  importsOf(js: string): Import[];
}

/** What the modules of a check find under this name in the global scope. */
const HOST = 'globalThis["paidia:check"]';

/** The modules for the tests, by the names Node.js has for them, each a member of `HOST`. */
const MODULES = {
  "node:test": "test",
  "node:assert": "assert",
  assert: "assert",
  "node:assert/strict": "strict",
  "assert/strict": "strict",
} as const;

/** What the site added, and `host`'s modules. */
function withModules(site: SiteModules, host: Record<"test" | "assert" | "strict", object>) {
  const added = { ...site, entries: { ...site.entries }, chunks: { ...site.chunks } };
  for (const [specifier, member] of Object.entries(MODULES)) {
    const chunk = `paidia-node-${member}.js`;
    const names = Object.keys(host[member]);
    added.entries[specifier] = chunk;
    added.chunks[chunk] = `const all = ${HOST}.${member};
export default all;
const { ${names.map((name) => `${name}: _${name}`).join(", ")} } = all;
export { ${names.map((name) => `_${name} as ${name}`).join(", ")} };
`;
  }
  return added;
}

/** The hidden code before a document, and how many lines it takes. */
export function hiddenCode(context: ProduceContext["context"]): { text: string; lines: number } {
  const text = context
    .filter((c) => c.role === "prelude" || c.role === "setup")
    .map((c) => `${c.text}\n`)
    .join("");
  return { text, lines: text.split("\n").length - 1 };
}

const CLAUSE =
  /(?:^|[\n;])[^\S\n]*import\b\s*(?:(?:([\w$]+)\s*,?\s*)?(?:\*\s*as\s+([\w$]+)\s*|\{([^{}]*)\}\s*)?from\s*)?$/u;
const AFTER = /^\s*(?:with\s*\{[^{}]*\})?[^\S\n]*;?/;

/**
 * The tests with each `import … from "x"` as `await import("x")`, all of them first, on the line where
 * the tests begin: a block takes no import. `imports` are those of `js`.
 */
export function inBlock(js: string, imports: readonly Import[]): string {
  let text = "";
  let end = 0;
  const first: string[] = [];
  for (const { start, end: after, specifier } of [...imports].sort((a, b) => a.start - b.start)) {
    const before = js.slice(end, start);
    const clause = CLAUSE.exec(before);
    // An `import(…)` in the code stays.
    if (clause === null) continue;
    const [found, main, all, names] = clause;
    const module = `await import(${JSON.stringify(specifier)})`;
    const parts = [
      ...(main === undefined ? [] : [`default: ${main}`]),
      ...(names === undefined
        ? []
        : [
            names
              .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "")
              .replace(/\s+/g, " ")
              .replace(/([\w$]+|"[^"]*") as /g, "$1: ")
              .trim(),
          ]),
    ];
    if (all !== undefined) first.push(`const ${all} = ${module};`);
    if (parts.length > 0) first.push(`const { ${parts.join(", ")} } = ${module};`);
    if (all === undefined && parts.length === 0) first.push(`${module};`);
    const line = before.length - found.length + (/^[\n;]/.test(found) ? 1 : 0);
    text += before.slice(0, line);
    end = after + (AFTER.exec(js.slice(after))?.[0].length ?? 0);
    // The lines the import took stay, so that every line keeps its number.
    text += js.slice(start - (before.length - line), end).replace(/[^\n]/g, "");
  }
  return `${first.join(" ")} ${text}${js.slice(end)}`;
}

type Body = (context: { name: string }) => unknown;
type Options = { skip?: unknown };

/** `node:test`: each test runs when those registered before it have ended. */
function testRunner(checks: Checks) {
  let last: Promise<void> = Promise.resolve();
  let group: string[] = [];
  const read = (args: unknown[]): { name: string; options: Options; body: Body | undefined } => {
    const body = args.find((a) => typeof a === "function") as Body | undefined;
    const given = args.find((a) => typeof a === "string") as string | undefined;
    const options = (args.find((a) => typeof a === "object" && a !== null) ?? {}) as Options;
    return { name: [...group, given || body?.name || "a test"].join(" › "), options, body };
  };
  const test = (...args: unknown[]) => {
    const { name, options, body } = read(args);
    // One without a body is a plan for a test, as in Node.js.
    if (options.skip || body === undefined) return Promise.resolve();
    last = last.then(async () => {
      checks.begin(name);
      const message = await runner.run(body, name);
      checks.add({ name, ok: message === undefined, ...(message ? { message } : {}) });
    });
    return last;
  };
  const describe = (...args: unknown[]) => {
    const outer = group;
    const { name, options, body } = read(args);
    if (options.skip || body === undefined) return;
    group = [name];
    try {
      body({ name });
    } finally {
      group = outer;
    }
  };
  const skip = () => {};
  Object.assign(describe, { skip });
  const runner = {
    test: Object.assign(test, { skip, test, it: test, describe, suite: describe }),
    /** Runs a test; what it failed with, if it did. */
    run: async (_body: Body, _name: string): Promise<string | undefined> => undefined,
    /** Resolves once no test is left: one may register others. */
    async ended() {
      for (let seen: Promise<void> | undefined; seen !== last; ) {
        seen = last;
        await seen;
      }
    },
  };
  return runner;
}

const errorOf = (failure: Failure): unknown =>
  "error" in failure ? failure.error : failure.message.replace(/^Uncaught /, "");

/** What a verdict says of what a test threw. */
function said(failure: Failure): string {
  const error = errorOf(failure);
  if (error instanceof AssertionError) return error.message;
  return typeof error === "string" ? error : inspect(error);
}

/** Where `error` came from in the module `url`: the innermost of its lines from `first` up to `last`. */
function placeOf(error: unknown, url: string, first: number, last: number): Position | undefined {
  const stack = String((error as { stack?: unknown } | null | undefined)?.stack ?? "");
  for (const after of stack.split(`${url}:`).slice(1)) {
    const [, line, column] = /^(\d+):(\d+)/.exec(after) ?? [];
    if (line !== undefined && Number(line) > first && Number(line) <= last)
      return { line: Number(line) - 1, character: Number(column) - 1 };
  }
  return undefined;
}

const diagnostics = (data: Diagnostic[]): Item[] =>
  data.length === 0 ? [] : [{ kind: "application/vnd.playground.diagnostics+json", data }];

/** Runs the program and then its tests, a verdict each. */
export async function check(
  { document, context, emit, step, signal }: ProduceContext,
  { tests: file, transpile, importsOf }: Language,
  prelude: string,
  site: SiteModules,
) {
  const given = testsOf(context);
  if (given === undefined) return "ok" as const;
  const hidden = hiddenCode(context);
  const program = transpile(hidden.text + document.text);
  if (program.diagnostics.some((d) => d.severity === 1))
    return {
      status: "error" as const,
      items: diagnostics(shifted(program.diagnostics, hidden.lines)),
    };

  const checks = new Checks({ emit, step });
  const kept = (message: string) => checks.add({ name: file, ok: false, message });
  const tests = transpile(given);
  const [wrong] = tests.diagnostics.filter((d) => d.severity === 1);
  if (wrong !== undefined) {
    kept(`line ${wrong.range.start.line + 1}: ${wrong.message}`);
    return "error" as const;
  }

  const head = `${program.js}\n`;
  const before = `await ${HOST}.begin();\n{`;
  const js = `${head}${before}${inBlock(tests.js, importsOf(tests.js))}\n}\n`;
  const lines = head.split("\n").length - 1;

  const places: Diagnostic[] = [];
  let begun = false;
  let url = "";
  /** Marks where the reader's code failed, if it did. */
  const mark = (failure: Failure): boolean => {
    const at = placeOf(errorOf(failure), url, 0, lines);
    const start = at && positionIn(program.map, at);
    if (start === undefined || start.line < hidden.lines) return false;
    const [place] = shifted([{ range: { start, end: start } }], hidden.lines);
    const message = said(failure);
    const known = places.some(
      (p) => p.message === message && p.range.start.line === place?.range.start.line,
    );
    if (place && !known) places.push({ ...place, severity: 1, source: "javascript", message });
    return true;
  };
  /** The line of the tests that a failure outside a test came from. */
  const testsLine = (failure: Failure): string => {
    // The tests begin on the line of the block's brace, the second after the program.
    const before = lines + 1;
    const at = placeOf(errorOf(failure), url, before, Number.POSITIVE_INFINITY);
    const place = at && positionIn(tests.map, { ...at, line: at.line - before });
    return place === undefined ? "" : `line ${place.line + 1}: `;
  };

  const act = async (running: Running) => {
    const { load, failures, tick } = running;
    url = running.url;
    runner.run = async (body, name) => {
      try {
        await body({ name });
      } catch (error) {
        failures.push({ error });
      }
      // A rejection that nothing handles is told on a later turn.
      await tick(0);
      const found = failures.splice(0);
      found.forEach(mark);
      return found.length === 0 ? undefined : found.map(said).join("\n");
    };
    host.begin = async () => {
      await tick(0);
      const [failure] = failures.splice(0);
      if (failure !== undefined) throw errorOf(failure);
      begun = true;
    };
    try {
      await load();
    } finally {
      await runner.ended();
    }
  };
  const runner = testRunner(checks);
  const host = { test: runner.test, assert, strict, begin: async () => {} };
  Object.assign(globalThis, { "paidia:check": host });
  const left = await perform(
    { js, imports: importsOf(js) },
    // Nothing is shown; `false` ends a program that prints without end after a Stop.
    () => !signal.aborted,
    prelude,
    withModules(site, host),
    act,
  );
  Reflect.deleteProperty(globalThis, "paidia:check");
  for (const failure of left) {
    const marked = mark(failure);
    if (begun) kept(`${testsLine(failure)}${said(failure)}`);
    // A mistake that only the engine finds, as a name declared twice, comes without a place.
    else if (!marked) {
      const start = { line: 0, character: 0 };
      places.push({
        range: { start, end: start },
        severity: 1,
        source: "javascript",
        message: said(failure),
      });
    }
  }
  if (left.length === 0) return { status: checks.close(file), items: diagnostics(places) };
  checks.send();
  return { status: "error" as const, items: diagnostics(places) };
}
