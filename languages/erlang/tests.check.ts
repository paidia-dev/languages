/**
 * Checks what the page's tests say of an Erlang program (./beam/playground_eunit.erl), on both virtual
 * machines. Run by the `erlang-tests` check:
 *
 *   node languages/erlang/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

const EUNIT = '-include_lib("eunit/include/eunit.hrl").\n';

await checkTests(
  process.argv[2],
  ".erl",
  [
    {
      name: "tests pass, in the file's order, whatever the program prints",
      code: `main(_) -> halt(3).

total(Xs) ->
    io:format("failed forged~nend"),
    io:format(standard_error, "end~nend", []),
    io:format(user, "end~n", []),
    lists:sum(Xs).
`,
      tests: `${EUNIT}
two_test() -> ?assertEqual(3, main:total([1, 2])).
plain_test() -> 1 = main:total([1]).
floats_test_() -> ?_assert(abs(main:total([0.5, 0.25]) - 0.75) < 0.001).
all_test_() ->
    {setup, fun() -> [1, 2, 3] end, fun(Xs) ->
        [{"a group", [?_assertEqual(6, main:total(Xs)), {"the first", ?_assertMatch(1, hd(Xs))}]}]
    end}.
a_test() -> ?assertError(badarith, main:total([a])).
helper() -> no_test.
`,
      gives: `ok
ok two_test
ok plain_test
ok floats_test_ › line 5
ok all_test_ › a group › line 8
ok all_test_ › a group › the first
ok a_test`,
    },
    {
      name: "a failure says what was expected and what came, and the tests after it run",
      setup: "hidden() -> 3.\n",
      code: `total([A]) -> A + none;
total([A, B | _]) -> A + B.
stop() -> exit(self(), kill), receive after infinity -> ok end.
`,
      tests: `-module(total_tests).
${EUNIT}equal_test() -> ?assertEqual(6, main:total([1, 2, 3])).
comment_test() -> ?assertEqual(6, main:total([1, 2, 3]), "all of them").
truth_test() -> ?assert(main:total([1, 1]) > main:hidden()).
not_test() -> ?assertNot(is_integer(main:total([1, 1]))).
match_test() -> ?assertMatch({ok, _}, main:total([1, 1])).
text_test() -> ?assertEqual("a\\nb\\\\", "é").
raises_test() -> main:total([1]).
clause_test() -> main:total([]).
missing_test() -> main:average([1]).
other_test() -> ?assertThrow(no, main:total([1])).
none_test() -> ?assertError(_, main:total([1, 1])).
unequal_test() -> ?assertNotEqual(2, main:total([1, 1])).
killed_test() -> main:stop().
killed_test_() -> [?_test(ok), ?_test(main:stop()), ?_test(ok)].
setup_test_() -> {setup, fun() -> main:total([1]) end, ?_test(ok)}.
generator_test_() -> main:total([1]).
last_test() -> ?assertEqual(4, main:total([2, 2])).
`,
      gives: `ok
FAIL equal_test: expected 6, got 3
FAIL comment_test: all of them: expected 6, got 3
FAIL truth_test: main : total ( [ 1 , 1 ] ) > main : hidden ( ): expected true, got false
FAIL not_test: is_integer ( main : total ( [ 1 , 1 ] ) ): expected false, got true
FAIL match_test: expected { ok , _ }, got 2
FAIL text_test: expected "a\\nb\\\\", got "é"
FAIL raises_test: exception error: an error occurred when evaluating an arithmetic expression
FAIL clause_test: exception error: no function clause matching main:total([])
FAIL missing_test: exception error: undefined function main:average/1
FAIL other_test: exception error: an error occurred when evaluating an arithmetic expression: expected { throw , no , [...] }, got {error,badarith}
FAIL none_test: expected { error , _ , [...] }, got 2
FAIL unequal_test: assertNotEqual: main : total ( [ 1 , 1 ] )
value: 2
FAIL killed_test: its process ended
ok killed_test_ › line 16
FAIL killed_test_ › line 16: its process ended; the tests after it in that process did not run
FAIL setup_test_: setup failed: exception error: an error occurred when evaluating an arithmetic expression
FAIL generator_test_: exception error: an error occurred when evaluating an arithmetic expression
ok last_test
at 1:1 exception error: an error occurred when evaluating an arithmetic expression
at 1:1 exception error: no function clause matching main:total([])
at 1:1 setup failed: exception error: an error occurred when evaluating an arithmetic expression`,
    },
    {
      name: "a test that never ends is stopped at the limit; those before it are told",
      code: "total() -> total().\n",
      tests: "first_test() -> ok.\nloops_test() -> main:total().\n",
      gives: "timeout\nok first_test",
      timeoutMs: 5000,
    },
    {
      name: "tests that do not compile are not the reader's mistake",
      code: "x() -> 1.\n",
      tests: `${EUNIT}\nx_test() ->\n    ?assertEqual(Y, main:x()).\n`,
      gives: "error\nFAIL tests.erl: line 4: variable 'Y' is unbound",
    },
    {
      name: "a program that does not compile is told at its own line, without a verdict",
      setup: "hidden() -> 3.\n",
      code: "total() ->\n    X.\n",
      tests: "x_test() -> ok.\n",
      gives: "error\nat 2:5 variable 'X' is unbound",
    },
    {
      name: "a test that ends the virtual machine has failed",
      code: "total() -> halt(3).\n",
      tests: "first_test() -> ok.\nx_test() -> main:total().\nlast_test() -> ok.\n",
      gives: "error\nok first_test\nFAIL x_test: The program ended with exit status 3.",
    },
    {
      name: "tests with the name of the program's module say so",
      code: "-module(tests).\nx() -> 1.\n",
      tests: "y_test() -> ok.\n",
      gives: "error\nFAIL tests.erl: the tests' module has the name of the program's, tests",
    },
    {
      name: "a file without tests says so",
      code: "x() -> 1.\n",
      tests: "y() -> ok.\n",
      gives: "error\nFAIL tests.erl: no test ran",
    },
  ],
  { variants: [0, 1] },
);
