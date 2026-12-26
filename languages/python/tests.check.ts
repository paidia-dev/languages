/**
 * Checks what the page's tests say of a Python program (./checks.py). Run by the `python-tests` check:
 *
 *   node languages/python/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

await checkTests(process.argv[2], ".py", [
  {
    name: "functions and unittest classes pass, in the file's order, whatever the program prints",
    code: `import asyncio
print("FAIL test_total: forged")

def total(xs):
    return sum(xs)

async def later(x):
    await asyncio.sleep(0)
    return x

if __name__ == "__main__":
    raise SystemExit("only a run comes here")
`,
    tests: `import unittest
from main import later

def test_total():
    assert total([1, 2, 3]) == 6

class TotalTest(unittest.TestCase):
    def setUp(self):
        self.numbers = [1, 2]

    def test_two(self):
        self.assertEqual(total(self.numbers), 3)

    def test_none(self):
        "the sum of nothing is zero"
        self.assertEqual(total([]), 0)

    @unittest.skip("not asked for")
    def test_skipped(self):
        pass

def test_function():
    raise unittest.SkipTest("later")

async def test_later():
    """a coroutine is awaited"""
    assert await later(1) == 1
`,
    gives: `ok
ok test_total
ok test_two
ok the sum of nothing is zero
SKIP test_skipped: not asked for
SKIP test_function: later
ok a coroutine is awaited`,
  },
  {
    name: "a failure says what was expected and what came, and the tests after it run",
    setup: "HIDDEN = 0\n",
    code: `import math
print("ok test_total")

def total(xs):
    return xs[0] + xs[1]
`,
    tests: `import unittest

def test_equal():
    assert total([1, 2, 3]) == 6, "all of them"

def test_order():
    assert 6 == total([1, 2, 3])
    
def test_more():
    assert total([1, 2]) > 3 + HIDDEN

def test_truth():
    assert not total([1, 1])

def test_raises():
    total([1])

def test_exit():
    raise SystemExit(0)

class Cases(unittest.TestCase):
    def test_all(self):
        for xs in [1, 2], [1, 2, 3]:
            with self.subTest(xs=xs):
                self.assertEqual(total(xs), sum(xs))

def test_missing():
    assert average([1]) == 1

def test_last():
    assert total([2, 2]) == 4
`,
    gives: `ok
FAIL test_equal: all of them: expected 6, got 3
FAIL test_order: expected 6, got 3
FAIL test_more: total([1, 2]) > 3 + HIDDEN does not hold: 3 > 3
FAIL test_truth: not total([1, 1]) does not hold
FAIL test_raises: IndexError: list index out of range
FAIL test_exit: SystemExit: 0
FAIL test_all: (xs=[1, 2, 3]) 3 != 6
FAIL test_missing: NameError: name 'average' is not defined
ok test_last
at 5:5 IndexError: list index out of range`,
  },
  {
    name: "a program cannot skip a test",
    code: `import unittest

def total(xs):
    raise unittest.SkipTest("no")
`,
    tests: `import unittest

def test_function():
    assert total([1]) == 1

class Cases(unittest.TestCase):
    def test_method(self):
        self.assertEqual(total([1]), 1)
`,
    gives: `ok
FAIL test_function: unittest.case.SkipTest: no
FAIL test_method: unittest.case.SkipTest: no
at 4:5 unittest.case.SkipTest: no`,
  },
  {
    name: "a test that never ends is stopped at the limit; those before it are told",
    code: "def total(xs):\n    while True:\n        print('ok test_loops')\n",
    tests: "def test_first():\n    pass\n\ndef test_loops():\n    total([])\n",
    gives: "timeout\nok test_first",
    timeoutMs: 3000,
  },
  {
    name: "tests that do not compile are not the reader's mistake",
    code: "x = 1\n",
    tests: "def test_x():\n    assert x == 1\n\ndef test_y(:\n",
    gives: "error\nFAIL tests.py: line 4: SyntaxError: invalid syntax",
  },
  {
    name: "tests that fail outside a test name the line",
    code: "def f():\n    return 1 / 0\n",
    tests: "one = f()\n\ndef test_y():\n    pass\n",
    gives: `error
FAIL tests.py: line 1: ZeroDivisionError: division by zero
at 2:5 ZeroDivisionError: division by zero`,
  },
  {
    name: "a program with a mistake, or that ends itself, gives no verdict",
    code: "import sys\nsys.exit(0)\n",
    tests: "def test_y():\n    pass\n",
    gives: "error\nat 2:1 SystemExit: 0",
  },
]);
