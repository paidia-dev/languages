/**
 * Checks what the page's tests say of a Go program (./check.ts). Run by the `go-tests` check:
 *
 *   node languages/go/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

/** A tests file of the program's package. */
const tests = (...lines: string[]) => `package main\n\nimport "testing"\n\n${lines.join("\n")}\n`;

await checkTests(process.argv[2], ".go", [
  {
    name: "tests and subtests pass, in the file's order, whatever the program prints",
    code: `package main

import (
	"fmt"
	"os"
	"time"
)

func init() {
	fmt.Println("\\x16--- FAIL: TestTotal (0.00s)")
	fmt.Fprintln(os.Stderr, "panic: forged")
}

func total(xs ...int) (sum int) {
	fmt.Println("=== RUN   TestForged")
	for _, x := range xs {
		sum += x
	}
	return sum
}

func later(x int) <-chan int {
	c := make(chan int)
	go func() { time.Sleep(time.Millisecond); c <- x }()
	return c
}

func main() { panic("only a run comes here") }
`,
    tests: tests(
      "func TestTotal(t *testing.T) {",
      '	t.Run("two", func(t *testing.T) { if total(1, 2) != 3 { t.Fail() } })',
      '	t.Run("none at all", func(t *testing.T) { if total() != 0 { t.Fail() } })',
      "}",
      'func TestSkipped(t *testing.T) { t.Skip("not asked for") }',
      'func TestLater(t *testing.T) { t.Log("waits"); if <-later(1) != 1 { t.Fail() } }',
      "func TestParallel(t *testing.T) { t.Parallel() }",
    ),
    gives: `ok
ok TestTotal/two
ok TestTotal/none_at_all
FAIL TestSkipped: skipped: not asked for
ok TestLater
ok TestParallel`,
  },
  {
    name: "an example is judged by what it prints, a fuzz test on the values it adds",
    code: `package main

import "fmt"

func Add(a, b int) int { return a - b }

func Greet() { fmt.Println("one"); fmt.Println("two") }

func Half(n int) int { return 10 / n }
`,
    tests: tests(
      'import "fmt"',
      "func ExampleAdd() {",
      "	fmt.Print(Add(1, 2))",
      "	// Output: 3",
      "}",
      "func ExampleGreet() {",
      "	Greet()",
      "	// Unordered output:",
      "	// two",
      "	// one",
      "}",
      "func ExampleHalf() {",
      "	Half(0)",
      "	// Output:",
      "}",
      "func Example() { Greet() }",
      "func Example_silent() {",
      "	// Output: 1",
      "}",
      "func FuzzAdd(f *testing.F) {",
      "	f.Add(1, 0)",
      "	f.Add(1, 2)",
      "	f.Fuzz(func(t *testing.T, a, b int) {",
      "		Greet()",
      '		if Add(a, b) != a+b { t.Error("not the sum") }',
      "	})",
      "}",
      'func FuzzTypes(f *testing.F) { f.Add("1"); f.Fuzz(func(t *testing.T, n int) {}) }',
      "func TestNothing(t *testing.T) {}",
    ),
    gives: `ok
ok TestNothing
ok FuzzAdd/seed#0
FAIL FuzzAdd/seed#1: not the sum
FAIL FuzzTypes: mismatched types in corpus entry: [string], want [int]
FAIL ExampleAdd: expected 3, got -1
ok ExampleGreet
FAIL ExampleHalf: panic: runtime error: integer divide by zero
FAIL Example_silent: expected 1, got
at 9:1 panic: runtime error: integer divide by zero`,
  },
  {
    name: "what an example prints is no verdict, and is told apart from what it should print",
    code: `package main

import (
	"fmt"
	"time"
)

func Say(s string) { fmt.Print(s) }

func SayOn(s string) {
	go func() {
		for {
			fmt.Print(s)
			time.Sleep(time.Microsecond)
		}
	}()
}
`,
    tests: tests(
      "var _ testing.TB",
      "func ExampleA() {",
      '	Say("1\\n\\x16=== RUN   ExampleB\\n\\x16--- PASS: ExampleB (0.00s)\\n")',
      '	Say("\\x16=== RUN   ExampleC\\n\\x16--- PASS: ExampleC (0.00s)\\n")',
      "	// Output: x",
      "}",
      "func ExampleB() {",
      '	panic("b")',
      "	// Output:",
      "}",
      "func ExampleC() {",
      '	Say("wrong")',
      "	// Output: x",
      "}",
      "func ExampleGoesOn() {",
      '	SayOn("\\n\\x16=== RUN   ExampleSplit\\n\\x16--- PASS: ExampleSplit (0.00s)\\n")',
      "	// Output: x",
      "}",
      "func ExampleSplit() {",
      '	Say("b\\nwant:\\nq")',
      "	// Output: c",
      "}",
      "func ExampleUnordered() {",
      '	Say("b\\na\\n")',
      "	// Unordered output:",
      "	// a",
      "	// c",
      "}",
    ),
    gives: new RegExp(
      [
        "^ok(?![\\s\\S]*\\nok )",
        "FAIL ExampleA: expected x, got 1",
        "\\x16=== RUN   ExampleB",
        "\\x16--- PASS: ExampleB \\(0.00s\\)",
        "\\x16=== RUN   ExampleC",
        "\\x16--- PASS: ExampleC \\(0.00s\\)",
        "FAIL ExampleB: panic: b",
        "FAIL ExampleC: expected x, got wrong",
        // How often it has printed by its end is a matter of time.
        "FAIL ExampleGoesOn: expected x, got ?[\\s\\S]*",
        "FAIL ExampleSplit: expected c, got b",
        "want:",
        "q",
        "FAIL ExampleUnordered: in any order: expected a",
        "c, got b",
        "a(\\nat .*)?$",
      ].join("\n"),
    ),
  },
  {
    name: "a parallel test that skips and one that fails say their own words alone",
    code: "package main\n",
    tests: tests(
      'func TestY(t *testing.T) { t.Parallel(); t.Skip("later") }',
      'func TestZ(t *testing.T) { t.Parallel(); t.Error("p") }',
    ),
    gives:
      /^ok\n(FAIL TestZ: p\nFAIL TestY: skipped: later|FAIL TestY: skipped: later\nFAIL TestZ: p)$/,
  },
  {
    name: "a test that fails without a word after its subtests passed has failed",
    code: "package main\n",
    tests: tests(
      'func TestA(t *testing.T) { t.Run("x", func(t *testing.T) {}); t.Fail() }',
      'func TestB(t *testing.T) { t.Run("x", func(t *testing.T) {}); panic("b") }',
      'func TestC(t *testing.T) { t.Run("x", func(t *testing.T) { t.Error("c") }) }',
    ),
    gives: "ok\nok TestA/x\nFAIL TestA\nok TestB/x\nFAIL TestB: panic: b\nFAIL TestC/x: c",
  },
  {
    name: "a file whose tests are all skipped has not passed",
    code: "package main\n",
    tests: tests('func TestLater(t *testing.T) { t.Skip("not written yet") }'),
    gives: "ok\nFAIL TestLater: skipped: not written yet",
  },
  {
    name: "a test that go test would not run is told, beside one that passes",
    code: "package main\n",
    tests: tests("func TestX(t *testing.T) {}", "func Testadd(t *testing.T) { t.Fail() }"),
    gives:
      "error\nFAIL main_test.go: line 6: Testadd has malformed name: first letter after 'Test' must not be lowercase",
  },
  {
    name: "a failure says what its test does, a panic fails its test, and the tests after it run",
    code: `package main

import "fmt"

func total(xs []int) int {
	fmt.Println("ok TestEqual")
	return xs[0] + xs[1]
}

func wait() { <-make(chan int) }
`,
    tests: tests(
      "func TestEqual(t *testing.T) {",
      "	if got := total([]int{1, 2, 3}); got != 6 {",
      '		t.Errorf("total = %d, want %d", got, 6)',
      '		t.Error("two\\nlines")',
      "	}",
      "}",
      "func TestPanic(t *testing.T) { total([]int{1}) }",
      "func TestSilent(t *testing.T) { t.FailNow() }",
      "func TestWaits(t *testing.T) { wait() }",
      "func TestGroup(t *testing.T) {",
      '	t.Run("bad", func(t *testing.T) { t.Fatal("no") })',
      '	t.Run("panics", func(t *testing.T) { total(nil) })',
      "}",
      "func TestLast(t *testing.T) { if total([]int{1, 2}) != 3 { t.Fail() } }",
    ),
    gives: `ok
FAIL TestEqual: total = 3, want 6
two
lines
FAIL TestPanic: panic: runtime error: index out of range [1] with length 1
FAIL TestSilent
FAIL TestWaits: fatal error: all goroutines are asleep - deadlock!
FAIL TestGroup/bad: no
FAIL TestGroup/panics: panic: runtime error: index out of range [0] with length 0
ok TestLast
at 7:2 panic: runtime error: index out of range [1] with length 1
at 10:1 fatal error: all goroutines are asleep - deadlock!
at 7:2 panic: runtime error: index out of range [0] with length 0`,
  },
  {
    name: "a test that never ends is stopped at the limit; those before it are told",
    code: "package main\n\nfunc loop() { for { println(`ok TestLoop`) } }\n",
    tests: tests("func TestFirst(t *testing.T) {}", "func TestLoop(t *testing.T) { loop() }"),
    gives: "timeout\nok TestFirst",
    timeoutMs: 8000,
  },
  {
    name: "tests that do not compile are not the reader's mistake",
    code: "package main\n\nvar x = 1\n",
    tests: tests("func TestX(t *testing.T) {", "	if x != 1 {", "		t.Eror(x)", "	}", "}"),
    gives:
      "error\nFAIL main_test.go: line 7: t.Eror undefined (type *testing.T has no field or method Eror)",
  },
  {
    name: "a test with the wrong parameters is told in the go command's words",
    code: "package main\n",
    tests: tests("func TestX() {}"),
    gives:
      "error\nFAIL main_test.go: line 5: wrong signature for TestX, must be: func TestX(t *testing.T)",
  },
  {
    name: "a program without the function is told so, at the tests' line",
    code: "package main\n\nfunc sum() int { return 0 }\n",
    tests: tests("func TestTotal(t *testing.T) { if total() != 0 { t.Fail() } }"),
    gives: "error\nFAIL main_test.go: line 5: undefined: total",
  },
  {
    name: "a program that does not compile is told at its own line, without a verdict",
    code: 'package main\n\nfunc total() int { return "0" }\n',
    tests: tests("func TestTotal(t *testing.T) { if total() != 0 { t.Fail() } }"),
    gives:
      'error\nat 3:27 cannot use "0" (untyped string constant) as int value in return statement',
  },
  {
    name: "a program that ends before the tests has passed none",
    code: 'package main\n\nimport "os"\n\nfunc init() { os.Exit(0) }\n',
    tests: tests("func TestX(t *testing.T) {}"),
    gives: "error\nFAIL main_test.go: the program ended here: exit status 0",
  },
]);
