/**
 * Checks what the page's tests say of a Gleam program (./verdicts.ts). Run by the `gleam-tests` check:
 *
 *   node languages/gleam/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

await checkTests(process.argv[2], ".gleam", [
  {
    name: "tests pass, in the file's order, whatever the program prints",
    code: `import gleam/io
import gleam/list

pub fn total(numbers: List(Int)) -> Int {
  io.println("FAIL forged")
  list.fold(numbers, 0, fn(sum, n) { sum + n })
}
`,
    tests: `import gleam/list
import main.{total}

pub fn main() { panic as "not run" }

pub fn two_test() { assert total([1, 2]) == 3 }

pub fn many_test() { assert total(list.repeat(1, 100)) > 99 }

fn helper_test() { panic }

pub fn also_helper_test(x: Int) { x }

pub fn a_result_test() {
  let assert Ok(1) = list.first([1])
  helper_test
}
`,
    gives: "ok\nok two_test\nok many_test\nok a_result_test",
  },
  {
    name: "a failure says what was expected and what came, and the tests after it run",
    code: `pub type Shape {
  Circle(radius: Float)
  Point
}

pub fn total(numbers: List(Int)) -> Int {
  case numbers {
    [] -> panic as "nothing to add"
    [first] -> first
    [_, ..rest] -> total(rest)
  }
}

pub fn later() -> Int { todo }

pub fn deep(n: Int) -> Int { 1 + deep(n + 1) }
`,
    tests: `import main.{Circle, Point, total}

pub fn right_test() { assert total([1, 2]) == 3 }

pub fn left_test() { assert 3 == total([1, 2]) }

pub fn message_test() { assert Circle(1.5) == Point as "the shape" }

pub fn lines_test() { assert "a\\nb" == "é" <> "a" }

pub fn less_test() { assert total([1, 2]) > 5 }

pub fn call_test() { assert is_even(total([1, 3]), True) }

pub fn value_test() { let assert Ok(x) = Error(total([4])) assert x == 1 }

pub fn panic_test() { total([]) }

pub fn todo_test() { main.later() }

pub fn deep_test() { main.deep(0) }

pub fn last_test() { assert total([1]) == 1 }

fn is_even(n: Int, _yes: Bool) { n % 2 == 0 }
`,
    gives: `ok
FAIL right_test: expected 3, got 2
FAIL left_test: expected 3, got 2
FAIL message_test: the shape: expected Point, got Circle(radius: 1.5)
FAIL lines_test: expected "a\\nb", got "éa"
FAIL less_test: assertion failed: total([1, 2]) > 5
left: 2
FAIL call_test: assertion failed: is_even(total([1, 3]), True)
argument 1: 3
FAIL value_test: Pattern match failed, no pattern matched the value.
value: Error(4)
FAIL panic_test: panic: nothing to add
FAIL todo_test: todo: \`todo\` expression evaluated. This code has not yet been implemented.
FAIL deep_test: RangeError: Maximum call stack size exceeded
ok last_test
at 8:5 panic: nothing to add
at 14:1 todo: \`todo\` expression evaluated. This code has not yet been implemented.`,
  },
  {
    name: "a test that never ends is stopped at the limit; those before it are told",
    code: "pub fn total(n: Int) -> Int { total(n) }\n",
    tests:
      "import main\npub fn first_test() { assert 1 + 0 == 1 }\npub fn loops_test() { main.total(1) }\n",
    gives: "timeout\nok first_test",
    timeoutMs: 5000,
  },
  {
    name: "tests that do not compile are not the reader's mistake",
    code: "pub fn total(n: Int) -> Int { n }\n",
    tests: 'import main\n\npub fn first_test() {\n  assert main.total("a") == 1\n}\n',
    gives: /^error\nFAIL main_test\.gleam: line 4: Type mismatch/,
  },
  {
    name: "a function that the program lacks",
    code: "pub fn totals(n: Int) -> Int { n }\n",
    tests: "import main\n\npub fn first_test() { assert main.total(1) == 1 }\n",
    gives: /^error\nFAIL main_test\.gleam: line 3: Unknown module value/,
  },
  {
    name: "a program that does not compile is told at its place, without a verdict",
    code: 'pub fn total(n: Int) -> Int {\n  "a"\n}\n',
    tests: "import main\npub fn first_test() { assert main.total(1) == 1 }\n",
    gives: /^error\nat 2:3 Type mismatch/,
  },
  {
    name: "tests in which no test ran",
    code: "pub fn total(n: Int) -> Int { n }\n",
    tests: "import main\npub fn first() { assert main.total(1) == 1 }\n",
    gives: "error\nFAIL main_test.gleam: no test ran",
  },
]);
