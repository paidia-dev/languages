/**
 * The `check` output of the Gleam package (docs/plan.md L67): the page's tests, as `gleam test` runs
 * them. They are the module `main_test` beside the program, `main`, which they import. Each public
 * function whose name ends in `_test` and that takes nothing is a test, in the file's order; it fails when
 * it panics. The compiler gives a failed `assert` its operands, and each panic its module and line.
 */
import type { Item } from "@paidia/protocol";
import type { Diagnostic, ProduceContext, TextDocument } from "@paidia/worker";
import { Checks, type Why, words } from "../checks.ts";
import type { Analysis, Problem } from "./compiler.ts";
import type { Namespace } from "./link.ts";

/** The name of the tests' file, for what keeps them from running. */
const TESTS = "main_test.gleam";

interface Operand {
  /** `literal` where the code has the value itself. */
  kind: string;
  value: unknown;
}

/** What Gleam throws for `assert`, `let assert`, `panic` and `todo`; bytes count the places. */
export interface Panic {
  gleam_error: string;
  message: string;
  module: string;
  function: string;
  file: string;
  line: number;
  /** An `assert`: `binary_operator`, `function_call` or `expression`. */
  kind?: string;
  start?: number;
  end?: number;
  expression_start?: number;
  operator?: string;
  left?: Operand;
  right?: Operand;
  arguments?: Operand[];
  /** What a `let assert` did not match. */
  value?: unknown;
}

const isPanic = (error: unknown): error is Panic =>
  typeof error === "object" && error !== null && "gleam_error" in error;

/**
 * Why a run or a test failed: `error` is what it threw, `show` Gleam's own `inspect`. `texts` are the
 * modules by name: the code of an assertion is told where the module that failed is one of them.
 */
export function reason(
  error: unknown,
  texts: ReadonlyMap<string, string>,
  show: (value: unknown) => string,
): Why {
  if (!isPanic(error))
    return { message: error instanceof Error ? `${error.name}: ${error.message}` : `${error}` };
  const { gleam_error: kind, message, left, right } = error;
  if (kind === "let_assert") return { message: `${message}\nvalue: ${show(error.value)}` };
  if (kind !== "assert") return { message: `${kind}: ${message}` };
  const own = message === "Assertion failed." ? undefined : message;
  if (error.operator === "==" && left && right) {
    // The expected side is the one written out, or the right one.
    const turned = left.kind === "literal" && right.kind !== "literal";
    const [expected, got] = turned ? [left, right] : [right, left];
    return {
      ...(own === undefined ? {} : { message: own }),
      expected: show(expected.value),
      got: show(got.value),
    };
  }
  const source = texts.get(error.module);
  const code =
    source === undefined
      ? ""
      : `: ${new TextDecoder().decode(new TextEncoder().encode(source).subarray(error.expression_start, error.end))}`;
  const values: [string, Operand | undefined][] = error.arguments?.map((a, at) => [
    `argument ${at + 1}`,
    a,
  ]) ?? [
    ["left", left],
    ["right", right],
  ];
  const lines = [
    ...(own === undefined ? [] : [own]),
    `assertion failed${code}`,
    ...values.flatMap(([name, a]) =>
      a === undefined || a.kind === "literal" ? [] : [`${name}: ${show(a.value)}`],
    ),
  ];
  return { message: lines.join("\n") };
}

export type Mark = Pick<Diagnostic, "range" | "severity" | "message">;

/** Marks the line of the reader's text where `error` was thrown; nothing if it was elsewhere. */
export function markOf(error: unknown, document: TextDocument, message: string): Mark | undefined {
  if (!isPanic(error) || error.module !== "main") return undefined;
  const line = error.line - 1;
  const { text, firstLine, codeEnd } = document;
  if (line < firstLine || line >= text.slice(0, codeEnd).split("\n").length) return undefined;
  const code = text.split("\n")[line] ?? "";
  const character = code.length - code.trimStart().length;
  return {
    range: { start: { line, character }, end: { line, character: code.trimEnd().length } },
    severity: 1,
    message,
  };
}

/** A line of the document as the reader counts: the hidden ones around theirs have a name of their own. */
export function lineIn(line: number, document: TextDocument, file = "src/main.gleam"): string {
  const { text, firstLine, codeEnd } = document;
  const last = text.slice(0, codeEnd).split("\n").length;
  if (line <= firstLine) return `setup.gleam:${line}`;
  return line > last ? `after.gleam:${line - last}` : `${file}:${line - firstLine}`;
}

/** What a run says of the error that ended it, with the words of a verdict and Gleam's place. */
export function explain(error: unknown, document: TextDocument, message: string): string {
  if (!isPanic(error)) return `error: ${message}\n`;
  const { module, file, line } = error;
  const place = module === "main" ? lineIn(line, document, file) : `${file}:${line}`;
  return `error: ${message}\n  at ${module}.${error.function} (${place})\n`;
}

/** The tests in the code generated for them, by name. */
export const testsIn = (js: string): string[] =>
  Array.from(js.matchAll(/^export function (\w+_test)\(\) \{/gm), ([, name = ""]) => name);

/** What the worker does for a check. */
export interface Host {
  analyse(program: string, tests: string): Promise<Analysis>;
  diagnostics(problems: Omit<Problem, "tests">[]): Item;
  /** `message`, a compiler's, as the page shows it. */
  explain(message: string): string;
  /** Loads the program and its tests, and runs `use` on the tests' module; what they print is dropped. */
  load(program: string, tests: string, use: (tests: Namespace) => Promise<void>): Promise<void>;
  show(value: unknown): string;
}

export async function check(ctx: ProduceContext, host: Host) {
  const { document, tests, signal } = ctx;
  if (tests === undefined) return "ok";
  const checks = new Checks(ctx);
  const program = document.text;

  const { ok, code, tests: compiled, diagnostics } = await host.analyse(program, tests);
  if (!ok || code === undefined || compiled === undefined) {
    if (diagnostics.some((d) => d.severity === 1 && !d.tests))
      return {
        status: "error" as const,
        items: [host.diagnostics(diagnostics.filter((d) => !d.tests))],
      };
    checks.add({
      name: TESTS,
      ok: false,
      message: diagnostics
        .filter((d) => d.severity === 1)
        .map((d) => `line ${d.range.start.line + 1}: ${host.explain(d.message)}`)
        .join("\n\n"),
    });
    return "error";
  }

  const texts = new Map([
    ["main", program],
    ["main_test", tests],
  ]);
  const places: Mark[] = [];
  await host.load(code, compiled, async (module) => {
    for (const name of testsIn(compiled)) {
      if (signal.aborted) return;
      checks.begin(name);
      try {
        await (module[name] as () => unknown)();
        checks.add({ name, ok: true });
      } catch (error) {
        const why = reason(error, texts, host.show);
        checks.add({ name, ok: false, ...why });
        const mark = markOf(error, document, words(why));
        if (mark) places.push(mark);
      }
    }
  });
  return {
    status: checks.close(TESTS),
    items: places.length > 0 ? [host.diagnostics(places as Problem[])] : [],
  };
}
