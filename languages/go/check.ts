/**
 * The page's tests (`check`, docs/plan.md L67) as `go test` takes them: the program and a file
 * `main_test.go` of its package, a `main` made for them (`testMain`), and Go's own package `testing`,
 * whose report (`-test.v=test2json`) goes to a file that only this worker reads (`Report`). The
 * examples are run by that `main`: `testing` writes what one printed into its report as it is, where a
 * line of it could pass for a verdict.
 */
import { type Checks, skipped } from "../checks.ts";
import { functionsOf, type GoFunction } from "./functions.ts";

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
  kind: "test" | "fuzz" | "example";
  /** What an example prints, by the comment that ends it, and whether its lines may come in any order. */
  output?: string;
  unordered?: boolean;
  /** Why it is no test that can run here, in the words of the `go` command or of its `vet`. */
  problem?: string;
}

/** `Test`, `TestX`, `Test_x`: what `go test` takes; `Testx` is another function. */
const NAMED = /^(Test|Fuzz|Example)(\p{Ll})?/u;
const OUTPUT = /^\s*(unordered )?output: *\n?/i;

/** Whether the parameters are one, a pointer to `testing`'s type of that name. */
const takes = (parameters: string, type: string): boolean =>
  new RegExp(
    `^(?:[\\p{L}_][\\p{L}\\p{Nd}_]*)?\\*(?:[\\p{L}_][\\p{L}\\p{Nd}_]*\\.)?${type},?$`,
    "u",
  ).test(parameters);

/** What `go vet`, which `go test` asks first, says of an example that can not be run as it is meant. */
function wrongExample({ name, parameters, returns, generic }: GoFunction, outputs: boolean[]) {
  if (parameters !== "") return `${name} should be niladic`;
  if (returns) return `${name} should return nothing`;
  if (generic) return `${name} should not have type params`;
  if (outputs.filter((is) => is).length > 1)
    return "there can only be one output comment block per example";
  if (outputs.slice(0, -1).includes(true))
    return "output comment block must be the last comment block";
  return undefined;
}

/**
 * The tests that `go test` runs of a file, in the file's order: `func TestX(t *testing.T)`,
 * `func FuzzX(f *testing.F)` on the values it adds itself, and `func ExampleX()` with a comment
 * `// Output:` at its end. An example without one is only compiled, as there.
 */
export function declaredTests(text: string): Test[] {
  return functionsOf(text).flatMap((declared): Test[] => {
    const { name, line, parameters, generic, returns, comments } = declared;
    const [, prefix, small] = NAMED.exec(name) ?? [];
    if (prefix === "Example") {
      if (small !== undefined) return [];
      const outputs = comments.map((comment) => OUTPUT.exec(comment));
      const example = { name, line, kind: "example" as const };
      const problem = wrongExample(
        declared,
        outputs.map((output) => output !== null),
      );
      if (problem !== undefined) return [{ ...example, problem }];
      const output = outputs.at(-1);
      if (!output) return [];
      const printed = comments.at(-1)?.slice(output[0].length) ?? "";
      return [{ ...example, output: printed, unordered: output[1] !== undefined }];
    }
    if (prefix === undefined) return [];
    const test = { name, line, kind: prefix === "Test" ? ("test" as const) : ("fuzz" as const) };
    const letter = prefix.charAt(0);
    const right = !returns && takes(parameters, letter);
    if (small !== undefined)
      return right
        ? [
            {
              ...test,
              problem: `${name} has malformed name: first letter after '${prefix}' must not be lowercase`,
            },
          ]
        : [];
    if (name === "TestMain" && !right)
      return [{ ...test, problem: "TestMain is not available here" }];
    const why = generic
      ? "test functions cannot have type parameters"
      : right
        ? undefined
        : `must be: func ${name}(${letter.toLowerCase()} *testing.${letter})`;
    return [why === undefined ? test : { ...test, problem: `wrong signature for ${name}, ${why}` }];
  });
}

/** What begins each line that an example printed, in the report. */
const PRINTED = "got ";

/**
 * The `main` that runs tests of the package, from the one that its first argument counts, and those of
 * one kind: a process has the tests, the next one the fuzz tests, a third the examples. What `testing`
 * says goes to the report, as it takes `os.Stdout` before the first test; each test has the program's
 * own. An example's is a file, judged as `testing` does; `os.Stdout` is never the report there, so what
 * an example left running prints does not come into it.
 */
export const testMain = (tests: readonly Test[]): string => {
  const rows = (kind: Test["kind"], row: (test: Test) => string) =>
    tests
      .filter((test) => test.kind === kind)
      .map((test) => `\t\t{${row(test)}},\n`)
      .join("");
  return `package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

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
	fuzzed := func(test func(*testing.F)) func(*testing.F) {
		return func(f *testing.F) {
			os.Stdout = out
			test(f)
		}
	}
	tests := []testing.InternalTest{
${rows("test", ({ name }) => `"${name}", given(_test.${name})`)}	}
	fuzz := []testing.InternalFuzzTarget{
${rows("fuzz", ({ name }) => `"${name}", fuzzed(_test.${name})`)}	}
	examples := []example{
${rows("example", ({ name, output, unordered }) => `"${name}", _test.${name}, ${JSON.stringify(output)}, ${unordered}`)}	}
	first, _ := strconv.Atoi(os.Args[1])
	before := func(some int) int {
		some = min(some, first)
		first -= some
		return some
	}
	tests = tests[before(len(tests)):]
	fuzz = fuzz[before(len(fuzz)):]
	examples = examples[before(len(examples)):]
	os.Args = []string{os.Args[0], "-test.v=test2json"}
	report, _ := os.OpenFile("${REPORT}", os.O_WRONLY, 0)
	_, _ = given, fuzzed
	if len(tests) > 0 {
		fuzz = nil
	} else if len(fuzz) == 0 {
		testing.Init()
		flag.Parse()
		for _, one := range examples {
			one.judge(report)
		}
		return
	}
	os.Stdout = report
	os.Exit(testing.MainStart(deps{}, tests, nil, fuzz, nil).Run())
}

type example struct {
	name      string
	run       func()
	output    string
	unordered bool
}

// Runs the example and compares what it prints, as testing's processRunResult does. A panic ends
// the process, and the report has no result then.
func (e example) judge(report io.Writer) {
	fmt.Fprintf(report, "\\x16=== RUN   %s\\n", e.name)
	out := os.Stdout
	file, err := os.CreateTemp("", "example")
	if err != nil {
		panic(err)
	}
	os.Stdout = file
	e.run()
	os.Stdout = out
	_, err = file.Seek(0, io.SeekStart)
	if err != nil {
		panic(err)
	}
	printed, err := io.ReadAll(file)
	if err != nil {
		panic(err)
	}
	file.Close()
	os.Remove(file.Name())
	lines := func(text string) []string {
		some := strings.Split(strings.TrimSpace(text), "\\n")
		if e.unordered {
			some = slices.Sorted(slices.Values(some))
		}
		return some
	}
	text := strings.TrimSpace(string(printed))
	if slices.Equal(lines(text), lines(e.output)) {
		fmt.Fprintf(report, "\\x16--- PASS: %s\\n", e.name)
		return
	}
	text = "${PRINTED}" + strings.ReplaceAll(text, "\\n", "\\n${PRINTED}")
	fmt.Fprintf(report, "%s\\n\\x16--- FAIL: %s\\n", text, e.name)
}

// What the main of "go test" gives package testing, without profiles, coverage and the search for
// new values, which nothing here asks for.
type deps struct{}

type entry = struct {
	Parent     string
	Path       string
	Data       []byte
	Values     []any
	Generation int
	IsSeed     bool
}

var errNone = errors.New("not available here")

func (deps) ImportPath() string                              { return "" }
func (deps) ModulePath() string                              { return "" }
func (deps) MatchString(_, _ string) (bool, error)           { return true, nil }
func (deps) SetPanicOnExit0(bool)                            {}
func (deps) StartCPUProfile(io.Writer) error                 { return errNone }
func (deps) StopCPUProfile()                                 {}
func (deps) StartTestLog(io.Writer)                          {}
func (deps) StopTestLog() error                              { return nil }
func (deps) WriteProfileTo(string, io.Writer, int) error     { return errNone }
func (deps) RunFuzzWorker(func(entry) error) error           { return errNone }
func (deps) ReadCorpus(string, []reflect.Type) ([]entry, error) { return nil, nil }
func (deps) ResetCoverage()                                  {}
func (deps) SnapshotCoverage()                               {}

func (deps) CoordinateFuzzing(time.Duration, int64, time.Duration, int64, int, []entry, []reflect.Type, string, string) error {
	return errNone
}

func (deps) InitRuntimeCoverage() (mode string, tearDown func(string, string) (string, error), snapcov func() float64) {
	return
}

// As internal/fuzz has it, which no archive here holds.
func (deps) CheckCorpus(values []any, types []reflect.Type) error {
	if len(values) != len(types) {
		return fmt.Errorf("wrong number of values in corpus entry: %d, want %d", len(values), len(types))
	}
	given := make([]reflect.Type, len(values))
	same := true
	for i, value := range values {
		given[i] = reflect.TypeOf(value)
		same = same && given[i] == types[i]
	}
	if !same {
		return fmt.Errorf("mismatched types in corpus entry: %v, want %v", given, types)
	}
	return nil
}
`;
};

/**
 * What begins a line about a test. `testing` puts an ESC before it where a test writes one itself. It
 * names no test (`=== NAME`) after one that has ended or waits for its turn.
 */
const MARK = "\x16";
const EVENT = /^(?:=== (\w+)|--- (PASS|FAIL|SKIP):) +(\S*)/;
/** What it puts around an error's text, and that ESC. */
const FRAMES = ["\x0f", "\x0e", "\x1b"];

/**
 * Reads what `testing` writes, as it writes it, and gives the verdicts. A test with subtests gives
 * those of the subtests, and one of its own where it says something itself or fails though they passed.
 * The values of a fuzz test are its subtests.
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
  /** What each example should print. */
  readonly #outputs: ReadonlyMap<string, Test>;

  constructor(checks: Checks, tests: readonly Test[]) {
    this.#checks = checks;
    this.#outputs = new Map(
      tests.filter(({ kind }) => kind === "example").map((test) => [test.name, test]),
    );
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
    if (this.#outputs.has(this.#current)) {
      this.#open.get(this.#current)?.push(line.slice(PRINTED.length));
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
    if (failed !== undefined && (result === "PASS" || (failed && said.length === 0))) return;
    this.#settle();
    const example = this.#outputs.get(name);
    if (result === "SKIP") this.#checks.add(skipped(name, said.join("\n")));
    else if (result === "PASS") this.#checks.add({ name, ok: true });
    else if (example !== undefined)
      this.#checks.add({
        name,
        ok: false,
        ...(example.unordered ? { message: "in any order" } : {}),
        expected: (example.output ?? "").trim(),
        got: said.join("\n"),
      });
    else if (said.length === 0) this.#silent = name;
    else this.#checks.add({ name, ok: false, message: said.join("\n") });
  }
}

/** The test a subtest is in: `TestA/b/c` is in `TestA/b`. */
const parentOf = (name: string): string | undefined => {
  const at = name.lastIndexOf("/");
  return at < 0 ? undefined : name.slice(0, at);
};
