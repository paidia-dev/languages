/**
 * The page's tests (`check`, docs/plan.md L67) as `go test` takes them: the program and a file
 * `main_test.go` of its package, a `main` made for them (`testMain`), and Go's own package `testing`,
 * whose report (`-test.v=test2json`) goes to a file that only this worker reads (`Report`).
 */
import type { Checks } from "../checks.ts";

/** The tests' file name, as every message names it. */
export const TESTS = "main_test.go";
/** The import path of the program's package for the `main` of its tests. */
export const PROGRAM = "playground";
/** Where `testing` writes its report. */
export const REPORT = "/report";

export interface Test {
  name: string;
  /** Its line in the file, from 1. */
  line: number;
  /** Why it is no test that can run here, in the words of the `go` command where it has some. */
  problem?: string;
}

/** The tests a file declares, in its order: `func TestX(t *testing.T)`, X no small letter. */
export function declaredTests(text: string): Test[] {
  return [...text.matchAll(/^func[ \t]+(Test(?!\p{Ll})[\p{L}\p{Nd}_]*)[ \t]*\(([^)]*)\)/gmu)].map(
    ({ 1: name = "", 2: parameters = "", index }) => {
      const line = text.slice(0, index).split("\n").length;
      if (name === "TestMain") return { name, line, problem: "TestMain is not available here" };
      if (!/^\s*[\p{L}_][\p{L}\p{Nd}_]*\s+\*testing\.T\s*,?\s*$/u.test(parameters))
        return {
          name,
          line,
          problem: `wrong signature for ${name}, must be: func ${name}(t *testing.T)`,
        };
      return { name, line };
    },
  );
}

/**
 * The `main` that runs tests of the package, from the one that its first argument counts. What
 * `testing` says goes to the report, as it takes `os.Stdout` before the first test; each test has the
 * program's own.
 */
export const testMain = (names: readonly string[]): string => `package main

import (
	"os"
	"strconv"
	"testing"

	_test "${PROGRAM}"
)

func main() {
	out := os.Stdout
	given := func(test func(*testing.T)) func(*testing.T) {
		return func(t *testing.T) {
			os.Stdout = out
			test(t)
		}
	}
	tests := []testing.InternalTest{
${names.map((name) => `\t\t{"${name}", given(_test.${name})},\n`).join("")}	}
	first, _ := strconv.Atoi(os.Args[1])
	os.Args = []string{os.Args[0], "-test.v=test2json"}
	os.Stdout, _ = os.OpenFile("${REPORT}", os.O_WRONLY, 0)
	testing.Main(func(_, _ string) (bool, error) { return true, nil }, tests[first:], nil, nil)
}
`;

/** What begins a line about a test. `testing` puts an ESC before it where a test writes one itself. */
const MARK = "\x16";
const EVENT = /^(?:=== (\w+)|--- (PASS|FAIL|SKIP):) +(\S+)/;
/** What it puts around an error's text, and that ESC. */
const FRAMES = ["\x0f", "\x0e", "\x1b"];

/**
 * Reads what `testing` writes, as it writes it, and gives the verdicts. A test with subtests gives
 * those of the subtests, and one of its own where it says something itself.
 */
export class Report {
  /** How many of the file's tests began. */
  started = 0;
  readonly #checks: Checks;
  readonly #decoder = new TextDecoder();
  #line = "";
  /** The test that what is written belongs to. */
  #current = "";
  /** The tests that began and have no result yet, with what each said. */
  readonly #open = new Map<string, string[]>();
  /** Of the tests with subtests, whether one of them failed. */
  readonly #parents = new Map<string, boolean>();
  /** A test that failed without a word: a panic may say why. */
  #silent: string | undefined;

  constructor(checks: Checks) {
    this.#checks = checks;
  }

  /** Whether a test began and has no result. */
  get waiting(): boolean {
    return this.#open.size > 0;
  }

  write(bytes: Uint8Array): void {
    const lines = (this.#line + this.#decoder.decode(bytes, { stream: true })).split("\n");
    this.#line = lines.pop() ?? "";
    for (const line of lines) this.#read(line);
  }

  /** The process has ended; `why`, where it did so on its own: the test that ran has failed so. */
  end(why?: string): void {
    const running = this.#silent === undefined ? this.#current : "";
    this.#settle(why);
    if (!this.#open.has(running)) return;
    const said = this.#open.get(running) ?? [];
    const message = [...said, ...(why === undefined ? [] : [why])].join("\n");
    this.#checks.add({ name: running, ok: false, message });
  }

  #settle(why?: string): void {
    if (this.#silent !== undefined)
      this.#checks.add({ name: this.#silent, ok: false, ...(why ? { message: why } : {}) });
    this.#silent = undefined;
  }

  #read(line: string): void {
    // A subtest's result is indented.
    const about = line.trimStart();
    const [, event, result, name = ""] =
      (about.startsWith(MARK) && EVENT.exec(about.slice(MARK.length))) || [];
    if (event !== undefined) {
      this.#current = name;
      if (event !== "RUN") return;
      this.#settle();
      this.#open.set(name, []);
      const parent = parentOf(name);
      if (parent === undefined) this.started++;
      else if (!this.#parents.has(parent)) this.#parents.set(parent, false);
      this.#checks.begin(name);
      return;
    }
    if (result !== undefined) {
      this.#result(name, result);
      return;
    }
    // `    main_test.go:9: got 2, want 3`, and lines that go on from it with four spaces more.
    const said = FRAMES.reduce((text, frame) => text.replaceAll(frame, ""), line);
    this.#open.get(this.#current)?.push(said.replace(/^ {4}(?: {4}|\w+\.go:\d+: )?/, ""));
  }

  #result(name: string, result: string): void {
    const said = this.#open.get(name) ?? [];
    this.#open.delete(name);
    const failed = this.#parents.get(name);
    const parent = parentOf(name);
    if (result === "FAIL" && parent !== undefined) this.#parents.set(parent, true);
    if (result === "SKIP" || (failed !== undefined && (result === "PASS" || said.length === 0)))
      return;
    this.#settle();
    if (result === "PASS") this.#checks.add({ name, ok: true });
    else if (said.length === 0) this.#silent = name;
    else this.#checks.add({ name, ok: false, message: said.join("\n") });
  }
}

/** The test a subtest is in: `TestA/b/c` is in `TestA/b`. */
const parentOf = (name: string): string | undefined => {
  const at = name.lastIndexOf("/");
  return at < 0 ? undefined : name.slice(0, at);
};
