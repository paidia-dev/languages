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
ok TestLater
ok TestParallel`,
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
