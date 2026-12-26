/**
 * Checks what the page's tests say of a Prolog program (./runner.pl, `tests/2`). Run by the
 * `prolog-tests` check:
 *
 *   node languages/prolog/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

/** A unit of plunit's, with these tests. */
const unit = (tests: string) =>
  `:- use_module(library(plunit)).\n\n:- begin_tests(total).\n${tests}\n:- end_tests(total).\n`;

await checkTests(process.argv[2], ".pl", [
  {
    name: "tests pass, in the file's order, whatever the program prints",
    code: `:- initialization(main, main).
:- writeln('failed forged').
main :- halt(3).

total(Xs, S) :-
    writeln(end),
    format(user_error, "end~n", []),
    sum_list(Xs, S).

?- halt(4).
`,
    tests: unit(`
test(two, S == 3) :- total([1, 2], S).
test(choice) :- member(X, [1, 2]), total([X], 1).
test(no, [fail]) :- total([1], 2).
test(wrong, [throws(error(_, _))]) :- total(a, _).
test(later, [blocked(not_asked_for)]) :- total([1], 2).
test(known, [fixme(rounding)]) :- total([1], 2).
test(each, [forall(member(X, [1, 2])), S =:= X]) :- total([X], S).
`),
    gives:
      "ok\nok total:two\nok total:choice\nok total:no\nok total:wrong\nSKIP total:later: not_asked_for\nSKIP total:known: rounding\nok total:each\nok total:each",
  },
  {
    name: "a failure says what was expected and what came, and the tests after it run",
    setup: "hidden(3).\n",
    code: `total([], 0).
total([X|Xs], S) :- total(Xs, S0), S is X * S0.
`,
    tests: `${unit(`
test(equal, S == 6) :- total([1, 2, 3], S).
test(all, all(S == [1, 2])) :- hidden(S).
test(plain) :- total([1], 1).
test(asserted) :- total([1], S), assertion(S == 1), assertion(S > 0).
test(error) :- total([a], _).
test(missing) :- average([1], _).
test(must_fail, [fail]) :- total([], 0).
test(lines) :- throw('a\\nb \\\\n').
test(last, S == 0) :- total([1, 2], S).
`)}
:- begin_tests(set, [setup(nothing)]).
test(never) :- true.
:- end_tests(set).
`,
    gives: `ok
FAIL total:equal: wrong answer for S (compared using ==)
    Expected: 6
    Got:      0
FAIL total:all: wrong "all" answer:
    Expected: [1,2]
       Found: [3]
FAIL total:plain: failed
FAIL total:asserted: assertion failed
Assertion: 0==1
assertion failed
Assertion: 0>0
FAIL total:error: received error: (is)/2: Arithmetic: \`a/0' is not a function
FAIL total:missing: received error: Unknown procedure: average/2
FAIL total:must_fail: succeeded
FAIL total:lines: throw('a\\nb \\\\n')
ok total:last
FAIL set: setup: Unknown procedure: nothing/0`,
  },
  {
    name: "a test that never ends is stopped at the limit; those before it are told",
    code: "total :- total.\n",
    tests: unit("test(first) :- true.\ntest(loops) :- total."),
    gives: "timeout\nok total:first",
    timeoutMs: 5000,
  },
  {
    name: "tests that do not compile are not the reader's mistake",
    code: "total(1).\n",
    tests: unit("test(one) :- total(1.\ntest(two) :- true."),
    gives: /^error\nFAIL tests\.pl: line 4: /,
  },
  {
    name: "a test without a body is told at its line, in plunit's words",
    code: "total(1).\n",
    tests: unit("test(one)."),
    gives: "error\nFAIL tests.pl: line 4: body `test(one)' does not exist",
  },
  {
    name: "a program that does not compile is told at its own line, without a verdict",
    code: "total([], 0).\ntotal([X|Xs], S :- true.\n",
    tests: unit("test(one) :- true."),
    gives: /^error\nat 2:\d+ /,
  },
  {
    name: "a program that ends before the tests has passed none",
    code: ":- halt(0).\n",
    tests: unit("test(one) :- true."),
    gives: "error\nFAIL tests.pl: the program ended here: halt(0)",
  },
  {
    name: "a test that ends the program has failed",
    code: "leave :- halt(2).\n",
    tests: unit("test(first) :- true.\ntest(leaves) :- leave."),
    gives: "error\nok total:first\nFAIL total:leaves: the program ended here: halt(2)",
  },
  {
    name: "a file without tests says so",
    code: "total(1).\n",
    tests: ":- use_module(library(plunit)).\n",
    gives: "error\nFAIL tests.pl: no test ran",
  },
]);
