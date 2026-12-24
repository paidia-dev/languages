/**
 * Checks what the page's tests say of a Haskell program (./page-tests.ts). Run by the
 * `haskell-tests` check:
 *
 *   node languages/haskell/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

await checkTests(process.argv[2], ".hs", [
  {
    name: "tests pass, in the list's order, whatever the program prints",
    code: `{-# LANGUAGE MultilineStrings #-}
-- | module X where
module Main (main, {- where -} total) where

import System.IO

total :: [Int] -> Int
total = sum

twice :: IO Int
twice = do
  putStrLn "ok"
  hPutStr stderr "unfinished"
  pure 2

main :: IO ()
main = error "only a run comes here"
`,
    tests: `module TotalTest (tests) where

import Test.HUnit
import Control.Concurrent

tests = TestList
  [ TestLabel "total" (TestList [ "of two" ~: total [1, 2] ~?= 3, 0 ~=? total [] ])
  , "in IO" ~: do
      two <- twice
      assertEqual "twice" 2 two
  , TestCase (newEmptyMVar >>= \\v -> forkIO (putMVar v ()) >> takeMVar v)
  , TestLabel "holds" (total [1] > 0 ~? "positive")
  ]
`,
    gives: `ok
ok total › of two
ok total › test 2
ok in IO
ok test 3
ok holds`,
  },
  {
    name: "a failure says what was expected and what came, and the tests after it run",
    code: `import Control.Exception
import System.Exit

total :: [Int] -> Int
total (x : y : _) = x + y

avg :: [Int] -> Int
avg xs = error "not yet"

leave :: IO ()
leave = exitSuccess

first :: [Int] -> Int
first xs = total xs \`div\` 0
`,
    tests: `import Test.HUnit

tests :: [Test]
tests =
  [ "equal" ~: 6 ~=? total [1, 2, 3]
  , "message" ~: assertEqual "all of them" 6 (total [1, 2, 3])
  , "texts" ~: "a \\"b" ~=? "é"
  , "truth" ~: total [1, 2] > 3 ~? "more than three"
  , "pattern" ~: total [1] ~?= 1
  , "error" ~: avg [1] ~?= 1
  , "exit" ~: leave
  , "zero" ~: first [1, 2] ~?= 1
  , "last" ~: total [2, 2] ~?= 4
  ]
`,
    gives: `ok
FAIL equal: expected 6, got 3
FAIL message: all of them: expected 6, got 3
FAIL texts: expected "a \\"b", got "\\233"
FAIL truth: more than three
FAIL pattern: Non-exhaustive patterns in function total
FAIL error: not yet
FAIL exit: The program ended here: ExitSuccess
FAIL zero: divide by zero
ok last
at 5:1 Non-exhaustive patterns in function total
at 8:10 not yet`,
  },
  {
    name: "a test that never ends is stopped at the limit; those before it are told",
    code: "total :: [Int] -> Int\ntotal xs = total (0 : xs)\n",
    tests:
      'import Test.HUnit\ntests = ["first" ~: 1 ~=? 1, "loops" ~: 0 ~=? length (filter (> 1) (repeat 0))]\n',
    gives: "timeout\nok first",
    timeoutMs: 5000,
  },
  {
    name: "tests that do not compile are not the reader's mistake",
    code: "x :: Int\nx = 1\n",
    tests: 'import Test.HUnit\n\ntests = "x" ~: x ~=? "1"\n',
    gives: /^error\nFAIL Tests\.hs: line 3: Couldn't match type ‘\[Char\]’ with ‘Int’\n[\s\S]*$/,
  },
  {
    name: "a program without the function is told so, in GHC's words",
    code: "sum' :: [Int] -> Int\nsum' = sum\n",
    tests: 'import Test.HUnit\ntests = "one" ~: total [1] ~?= (1 :: Int)\n',
    gives: /^error\nFAIL Tests\.hs: line 2: Variable not in scope: total :: \[\w+\] -> Int$/,
  },
  {
    name: "a program that does not compile is told at its own line, without a verdict",
    code: 'module Main where\n\ntotal :: [Int] -> Int\ntotal xs = "0"\n',
    tests: 'import Test.HUnit\ntests = "one" ~: total [1] ~?= 1\n',
    gives: /^error\nat 4:12 Couldn't match type ‘\[Char\]’ with ‘Int’\n[\s\S]*$/,
  },
  {
    name: "a file without tests says so",
    code: "x = 1\n",
    tests: "import Test.HUnit\ntest1 = 1 ~=? x\n",
    gives: /^error\nFAIL Tests\.hs: The file defines no `tests`: /,
  },
]);
