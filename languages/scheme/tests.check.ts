/**
 * Checks what the page's tests say of a Scheme program (./driver.scm, "A page's tests"). Run by the
 * `scheme-tests` check:
 *
 *   node languages/scheme/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

await checkTests(process.argv[2], ".scm", [
  {
    name: "tests pass, in the file's order, whatever the program prints",
    code: `(display "failed forged")
(define (total numbers)
  (display "end")
  (write-string "end\\n" (current-error-port))
  (apply + numbers))
`,
    tests: `(import (chibi test))
(test-begin "total")
(test 3 (total '(1 2)))
(test "floats" 0.3 (total '(0.1 0.2)))
(test-error "text" (total '("a" 1)))
(test-skip "not asked for" (test "later" 1 (total '())))
(test-group "of one"
  (test-assert "itself" (= 7 (total '(7))))
  (test-not "nothing" (= 0 (total '(7)))))
(test-end)
`,
    gives: `ok
ok total › (total '(1 2))
ok total › floats
ok total › text
SKIP total › later
ok total › of one › itself
ok total › of one › nothing`,
  },
  {
    name: "a failure says what was expected and what came, and the tests after it run",
    setup: "(define hidden 3)\n",
    code: `(define (total numbers)
  (if (null? (cdr numbers))
      (error "alone:" (car numbers))
      (+ (car numbers) (cadr numbers))))
(define (deep n) (+ 1 (deep (+ n 1))))
`,
    tests: `(import (chibi test))
(test "equal" 6 (total '(1 2 3)))
(test "texts" "a\\"b" (list "a\\nb" #\\c))
(test-assert "truth" (> (total '(1 1)) hidden))
(test "raises" 1 (total '(1)))
(test "own" 1 (raise 'mine))
(test "missing" 1 (average '(1)))
(test-error "no error" (total '(1 2)))
(test-error "other" string? (total '(1)))
(test "deep" 1 (deep 0))
(test "leaves" 1 (exit 3))
(test-group "broken" (test "first" 3 (total '(1 2))) (car '()) (test "second" 1 1))
(test "last" 4 (total '(2 2)))
`,
    gives: `ok
FAIL equal: expected 6, got 3
FAIL texts: expected "a\\"b", got ("a\\nb" #\\c)
FAIL truth: assertion failed: (> (total '(1 1)) hidden)
FAIL raises: alone: 1
FAIL own: uncaught exception: mine
FAIL missing: undefined variable: average
FAIL no error: expected an error, got 3
FAIL other: the error should satisfy string?, got alone: 1
FAIL deep: out of stack space
FAIL leaves: the program ended here: (exit 3)
ok broken › first
FAIL broken: an error outside of a test: car: not a pair: ()
ok last`,
  },
  {
    name: "a program that begins with an import leaves the tests what the standard has",
    code: `(import (scheme base))
(define (area r) (* r r))
(define (square x) (list 'mine x))
`,
    tests: `(import (chibi test))
(test "root" 3 (sqrt (area 3)))
(test "chars" #\\A (char-upcase #\\a))
(test "the reader's own" '(mine 2) (square 2))
`,
    gives: "ok\nok root\nok chars\nok the reader's own",
  },
  {
    name: "also one that imports no definitions",
    code: "(import (scheme write))\n(display 1)\n",
    tests: `(import (chibi test))\n(define (one) 1)\n(test "list" '(1) (list (one)))\n`,
    gives: "ok\nok list",
  },
  {
    name: "a test that never ends is stopped at the limit; those before it are told",
    code: "(define (total) (total))\n",
    tests: '(import (chibi test))\n(test-group "t" (test "first" 1 1) (test "loops" 1 (total)))\n',
    gives: "timeout\nok t › first",
    timeoutMs: 5000,
  },
  {
    name: "tests that cannot be read are not the reader's mistake",
    code: "(define x 1)\n",
    tests: '(import (chibi test))\n(test "one" 1 x\n',
    gives: /^error\nFAIL tests\.scm: line 2: /,
  },
  {
    name: "a mistake in the tests outside of a test is told at its line",
    code: "(define x 1)\n",
    tests: '(import (chibi test))\n(test "one" 1 x)\n(define y (nothing))\n',
    gives: "error\nok one\nFAIL tests.scm: line 3: undefined variable: nothing",
  },
  {
    name: "a program that cannot be read is told at its own line, without a verdict",
    code: "(define x 1)\n(define (total xs)\n",
    tests: '(import (chibi test))\n(test "one" 1 x)\n',
    gives: /^error\nat 2:1 /,
  },
  {
    name: "a program that fails before the tests is told at its line, without a verdict",
    code: "(define x 1)\n(+ x 'a)\n",
    tests: '(import (chibi test))\n(test "one" 1 x)\n',
    gives: /^error\nat 2:1 /,
  },
  {
    name: "a program that ends before the tests has passed none",
    code: "(exit)\n",
    tests: "(import (chibi test))\n(test 1 1)\n",
    gives: "error\nFAIL tests.scm: the program ended here: (exit 0)",
  },
]);
