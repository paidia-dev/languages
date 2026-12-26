/**
 * Checks what the page's tests say of a Nix expression (./check.ts). Run by the `nix-tests` check:
 *
 *   node languages/nix/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

await checkTests(process.argv[2], ".nix", [
  {
    name: "tests pass, in the file's order, whatever the program traces",
    code: `{
  total = numbers: builtins.trace "failed forged\\nend" (builtins.foldl' builtins.add 0 numbers);
}
`,
    tests: `{ lib ? import <nixpkgs/lib> }:
let inherit (import ./main.nix) total; in
lib.runTests {
  testTwo = { expr = total [ 1 2 ]; expected = 3; };
  "test of none" = { expr = total [ ]; expected = 0; };
  helper = 5;
  testFails = { expr = (builtins.tryEval (throw "no")).success; expected = false; };
  testAll = lib.testAllTrue [ (total [ 1 ] == 1) true ];
}
`,
    gives: "ok\nok testTwo\nok test of none\nok testFails\nok testAll",
  },
  {
    name: "a program that Nix cannot read is told once",
    code: "{ x = 1; x = 2; }\n",
    tests: `{
  testA = { expr = (import ./main.nix).x; expected = 1; };
  testB = { expr = (import ./main.nix).x; expected = 1; };
}
`,
    gives: /^error\nat 1:\d+ attribute 'x' already defined[^\n]*$/,
  },
  {
    name: "a failure says what was expected and what came, and the tests after it run",
    setup: "let hidden = 3; in\n",
    code: `{
  total = numbers: builtins.head numbers + hidden;
  deep = n: 1 + (import ./main.nix).deep (n + 1);
  never = throw "not written yet";
}
`,
    tests: `with import ./main.nix;
{
  testSum = { expr = total [ 1 2 ]; expected = 4 + 1; };
  testText = { expr = "a\\nb\\\\"; expected = { a = [ 1 null ]; }; };
  testError = { expr = total [ "a" ]; expected = 1; };
  testThrow = { expr = never; expected = 1; };
  testEmpty = { expr = total [ ]; expected = 1; };
  testMissing = { expr = (import ./main.nix).average; expected = 1; };
  testDeep = { expr = deep 0; expected = 1; };
  testNoExpr = { expected = 1; };
  testLast = { expr = total [ 0 ]; expected = 3; };
}
`,
    gives: `ok
FAIL testSum: expected 5, got 4
FAIL testText: expected { a = [ 1 null ]; }, got "a\\nb\\\\"
FAIL testError: cannot coerce an integer to a string: 3
FAIL testThrow: not written yet
FAIL testEmpty: 'builtins.head' called on an empty list
FAIL testMissing: attribute 'average' missing
FAIL testDeep: stack overflow; max-call-depth exceeded
FAIL testNoExpr: attribute 'expr' missing
ok testLast
at 2:44 cannot coerce an integer to a string: 3
at 4:11 not written yet
at 2:20 'builtins.head' called on an empty list
at 3:18 stack overflow; max-call-depth exceeded`,
  },
  {
    name: "the files beside main.nix are there, and only the named tests run",
    code: "{ x = import ./one.nix; }\n",
    files: [{ name: "one.nix", text: "1\n" }],
    tests: `{ tests = [ "b" ]; b = { expr = (import ./main.nix).x; expected = 1; }; testA = { }; }\n`,
    gives: "ok\nok b",
  },
  {
    name: "a test that never ends is stopped at the limit; those before it are told",
    code: `{ f = _: builtins.match "(a*)*b" "${"a".repeat(40)}"; }\n`,
    tests: `{
  testFirst = { expr = 1; expected = 1; };
  testLoops = { expr = (import ./main.nix).f 1; expected = 1; };
}
`,
    gives: "timeout\nok testFirst",
    timeoutMs: 6000,
  },
  {
    name: "tests that Nix cannot read are not the reader's mistake",
    code: "{ x = 1; }\n",
    tests: "{\n  testX = { expr = 1 expected = 1; };\n}\n",
    gives: `error
FAIL tests.nix: line 2: syntax error, unexpected '=', expecting ';'`,
  },
  {
    name: "a program that Nix cannot read is told at its own line, without a verdict",
    setup: "let hidden = 3; in\n",
    code: "{\n  x = y;\n}\n",
    tests: "{ testX = { expr = (import ./main.nix).x; expected = 1; }; }\n",
    gives: "error\nat 2:7 undefined variable 'y'",
  },
  {
    name: "a file without tests says so",
    code: "{ x = 1; }\n",
    tests: "{ y = 1; }\n",
    gives: "error\nFAIL tests.nix: no test ran",
  },
]);
