/**
 * The `check` output of the JavaScript and TypeScript packages (docs/plan.md L67): the page's tests, as
 * Node.js's own test runner takes them. No browser has `node:test` and `node:assert`, so ours stand in
 * for them: `test` and `it`, `describe` and `suite`, `skip`, `todo` and `only` of each, and ./assert.ts.
 * What they lack is there by name, and says so when it is used.
 *
 * The program and its tests are one module: the program, then the tests in a block, with their imports
 * as `await import(…)`. So the tests see every name of the program, exported or not, and the program
 * none of theirs. A test begins when the one before has ended; what it leaves running is not waited for.
 *
 * What fails in the program is a diagnostic at its line, found through the source map; what keeps the
 * tests from running is a verdict under the name of their file. The type errors of a TypeScript program
 * are a verdict under the program's name, before those of the tests, which run all the same.
 */
import type { Item } from "@paidia/protocol";
import type { Diagnostic, ProduceContext } from "@paidia/worker";
import { Checks, skipped, type Why, words } from "../checks.ts";
import { AssertionError, assert, strict } from "./assert.ts";
import { type Failure, perform, type Running } from "./execute.ts";
import { filesOf } from "./files.ts";
import { inspect } from "./inspect.ts";
import { isError, type Language } from "./language.ts";
import type { Import, SiteModules } from "./library.ts";
import { positionIn } from "./positions.ts";
import { Source } from "./stack.ts";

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

type Body = (context: object) => unknown;
type Options = { skip?: unknown; todo?: unknown; plan?: unknown };

/** What stands for a member of `node:test` that is not here: whoever uses it is told its name. It can be printed. */
function missing(name: string): unknown {
  const tell = () => {
    throw new Error(`A playground's tests have no ${name}.`);
  };
  Object.defineProperty(tell, "name", { value: name });
  return new Proxy(tell, {
    get: (of, key) => (typeof key === "symbol" || key in of ? Reflect.get(of, key) : tell()),
  });
}
const allMissing = (names: readonly string[], owner = "") =>
  Object.fromEntries(names.map((name) => [name, missing(`${owner}${name}`)]));

const HOOKS = ["after", "afterEach", "before", "beforeEach", "mock"];
const NOT_IN_MODULE = [...HOOKS, "run", "snapshot"];
const NOT_IN_CONTEXT = [...HOOKS, "plan", "runOnly", "signal", "skip", "test", "todo", "waitFor"];

/** `node:test`: each test runs when those registered before it have ended. */
export function testRunner(checks: Checks) {
  let last: Promise<void> = Promise.resolve();
  let group: { names: string[]; off?: string | undefined } = { names: [] };
  const read = (args: unknown[], more: Options) => {
    const body = args.find((a) => typeof a === "function") as Body | undefined;
    const given = args.find((a) => typeof a === "string") as string | undefined;
    const said = (args.find((a) => typeof a === "object" && a !== null) ?? {}) as Options;
    const { skip, todo, plan } = { ...said, ...more };
    return {
      name: [...group.names, given || body?.name || "a test"].join(" › "),
      body: skip ? undefined : body,
      // Why it does not count. Of `false`, which a program may compute, nothing is left to do; one
      // without a body is a plan for a test, as in Node.js.
      off: skip
        ? told(skip)
        : (todo !== undefined && todo !== false) || body === undefined
          ? ["todo", told(todo)].filter((part) => part !== "").join(": ")
          : group.off,
      plan,
    };
  };
  const told = (reason: unknown) => (typeof reason === "string" ? reason : "");
  const testWith =
    (more: Options) =>
    (...args: unknown[]) => {
      const { name, body, off, plan } = read(args, more);
      last = last.then(async () => {
        checks.begin(name);
        if (off !== undefined || body === undefined) {
          // A todo runs, and whether it fails does not count.
          if (body !== undefined) await runner.run(body, name);
          checks.add(skipped(name, off));
          return;
        }
        const why: Why | undefined =
          plan === undefined
            ? await runner.run(body, name)
            : { message: "A playground's tests have no option plan." };
        checks.add({ name, ok: why === undefined, ...why });
      });
      return last;
    };
  const describeWith =
    (more: Options) =>
    (...args: unknown[]) => {
      const { name, body, off } = read(args, more);
      if (body === undefined) {
        // The tests in it are not known: the group has the verdict.
        last = last.then(() => checks.add(skipped(name, off)));
        return;
      }
      const outer = group;
      group = { names: [name], off };
      try {
        body({ name });
      } finally {
        group = outer;
      }
    };
  // `only` counts in Node.js with a flag of the command alone.
  const kinds = (make: typeof testWith | typeof describeWith) =>
    Object.assign(make({}), {
      skip: make({ skip: true }),
      todo: make({ todo: true }),
      only: make({}),
    });
  const test = kinds(testWith);
  const describe = kinds(describeWith);
  const runner = {
    test: Object.assign(test, {
      ...{ test, it: test, describe, suite: describe },
      ...allMissing(NOT_IN_MODULE),
    }),
    /** What a test is given. */
    context: (name: string): object => ({
      ...{ name, fullName: name, assert, diagnostic: () => {} },
      ...allMissing(NOT_IN_CONTEXT, "t."),
    }),
    /** Runs a test; what it failed with, if it did. */
    run: async (_body: Body, _name: string): Promise<Why | undefined> => undefined,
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
function said(failure: Failure): Why {
  const error = errorOf(failure);
  if (error instanceof AssertionError) return error.why;
  return { message: typeof error === "string" ? error : inspect(error) };
}

const diagnostics = (data: Diagnostic[]): Item[] =>
  data.length === 0 ? [] : [{ kind: "application/vnd.playground.diagnostics+json", data }];

/** Runs the program and then its tests, a verdict each. */
export async function check(
  { document, tests: given, emit, step, signal }: ProduceContext,
  language: Language,
  prelude: string,
  site: SiteModules,
) {
  if (given === undefined) return "ok" as const;
  const { extension, transpile, importsOf, typeErrors } = language;
  const file = `tests${extension}`;
  const program = transpile(document.text);
  if (program.diagnostics.some(isError))
    return { status: "error" as const, items: diagnostics(program.diagnostics) };

  const checks = new Checks({ emit, step });
  const kept = (message: string) => checks.add({ name: file, ok: false, message });
  const tests = transpile(given);
  const [wrong] = tests.diagnostics.filter(isError);
  if (wrong !== undefined) {
    kept(`line ${wrong.range.start.line + 1}: ${wrong.message}`);
    return "error" as const;
  }

  const head = `${program.js}\n`;
  const before = `await ${HOST}.begin();\n{`;
  const js = `${head}${before}${inBlock(tests.js, importsOf(tests.js))}\n}\n`;
  const lines = head.split("\n").length - 1;
  const imports = importsOf(js);
  const files = filesOf(document, { js, imports }, language);
  if (files.wrong.length > 0) return { status: "error" as const, items: diagnostics(files.wrong) };
  const source = new Source(document, language, program.map, files.ran);

  const places: Diagnostic[] = [];
  const mistyped = (await typeErrors?.(document)) ?? [];
  if (mistyped.length > 0) {
    // The editor shows no hidden line; the verdict names it.
    places.push(...mistyped.filter((d) => source.mark(d.range.start, d.message)));
    const lines = mistyped.map((d) => `${source.told(d.range.start)}: ${d.message}`);
    checks.add({ name: `main${extension}`, ok: false, message: lines.join("\n") });
  }
  let begun = false;
  let url = "";
  /** The calls a failure came through: those in the files, and from the line `from` of the module up to `to`. */
  const calls = (failure: Failure, from: number, to: number) =>
    source
      .calls(errorOf(failure), url)
      .filter((call) => call.url !== url || (call.at.line >= from && call.at.line < to));
  /** Marks where the reader's code failed, if it did. */
  const mark = (failure: Failure): boolean => {
    const found = source.markCall(calls(failure, 0, lines), words(said(failure)));
    if (found === undefined) return false;
    const { message, range } = found;
    if (!places.some((p) => p.message === message && p.range.start.line === range.start.line))
      places.push(found);
    return true;
  };
  /** The line of the tests that a failure outside a test came from. */
  const testsLine = (failure: Failure): string => {
    // The tests begin on the line of the block's brace, the second after the program.
    const before = lines + 1;
    const call = calls(failure, before, Number.POSITIVE_INFINITY).find((c) => c.url === url);
    const place = call && positionIn(tests.map, { ...call.at, line: call.at.line - before });
    return place === undefined ? "" : `line ${place.line + 1}: `;
  };

  const act = async (running: Running) => {
    const { load, failures, tick } = running;
    url = running.url;
    runner.run = async (body, name) => {
      try {
        await body(runner.context(name));
      } catch (error) {
        failures.push({ error });
      }
      // A rejection that nothing handles is told on a later turn.
      await tick(0);
      const found = failures.splice(0);
      found.forEach(mark);
      const whys = found.map(said);
      return whys.length > 1 ? { message: whys.map(words).join("\n") } : whys[0];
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
    { js, imports, files },
    // Nothing is shown; `false` ends a program that prints without end after a Stop.
    { print: () => !signal.aborted, table: () => !signal.aborted },
    prelude,
    withModules(site, host),
    act,
  );
  Reflect.deleteProperty(globalThis, "paidia:check");
  for (const failure of left) {
    const marked = mark(failure);
    if (begun) kept(`${testsLine(failure)}${words(said(failure))}`);
    // A mistake that only the engine finds, as a name declared twice, comes without a place.
    else if (!marked) {
      const start = { line: 0, character: 0 };
      places.push({
        range: { start, end: start },
        severity: 1,
        source: language.id,
        message: words(said(failure)),
      });
    }
  }
  if (left.length === 0) return { status: checks.close(file), items: diagnostics(places) };
  checks.send();
  return { status: "error" as const, items: diagnostics(places) };
}
