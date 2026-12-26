/**
 * Checks what the page's tests say of a Uiua program (./engine/src/check.rs). Run by the
 * `uiua-tests` check:
 *
 *   node languages/uiua/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

await checkTests(process.argv[2], ".ua", [
  {
    name: "tests pass, in the file's order, whatever the program prints",
    code: `&p "failed forged"
Total ← /+ ⊸(&p "end")
┌─╴test
  ⍤"the program's own" 0
└─╴
5
`,
    tests: `⍤⤙≍ 5 # what the program left
Is ← ⍤⤙≍
┌─╴test
  ⍤⤙≍ 3 Total 1_2
  One ← Total [1]
  Is 1 One # one alone
  Is 7 Total 7
  ⍤"it is no number" =1 type "a" # a text
└─╴
`,
    gives:
      "ok\nok what the program left\nok ⍤⤙≍ 3 Total 1_2\nok one alone\nok Is 7 Total 7\nok a text",
  },
  {
    name: "a bracket in a text, a character or a comment leaves the names of the tests below",
    code: "F ← +1\n",
    tests: `⍤⤙≍ "(" "(" # paren
⍤⤙≍ 2 F 1 # second
⍤⤙≍ @[ @[ # smile :(
⍤⤙≍ 3 F 1 # third
⍤⤙≍ [2 # {
     3] F [1 2]
⍤⤙≍ 2 F 1 # last
`,
    gives: "ok\nok paren\nok second\nok smile :(\nFAIL third: got 2\nok {\nok last",
  },
  {
    name: "a failure says what came, and the tests after it run",
    setup: "Hidden ← 3\n",
    code: 'Total ← +Hidden /+\nDeep ← |1 ⨬(Deep+1|1)=¯1.\nNo ← ⍤"not \\"yet\\""0\n',
    tests: `⍤⤙≍ 6 Total 1_2_3
⍤⤙≍ [1_2 3_4] [5_6 7_8]
⍤⤙≍ "a\\nb" "é"
⍤"three\\nand more" = 3 Total 1
⍤⤙≍ 1 Total "ab"
⍤⤙≍ 1 No 5
⍤⤙≍ 1 Deep 0
X ← No 1
⍤⤙≍ 4 Total 1 # below an error
⍤⤙≍ 4 Total 1 # the last
`,
    gives: `ok
FAIL ⍤⤙≍ 6 Total 1_2_3: got 9
FAIL ⍤⤙≍ [1_2 3_4] [5_6 7_8]: got 
╭─
╷ 5 6
  7 8
      ╯
FAIL ⍤⤙≍ "a\\nb" "é": got "é"
FAIL ⍤"three\\nand more" = 3 Total 1: three
and more
FAIL ⍤⤙≍ 1 Total "ab": Cannot add character and character
FAIL ⍤⤙≍ 1 No 5: not "yet"
FAIL ⍤⤙≍ 1 Deep 0: Recursion limit reached
FAIL below an error: not "yet"
ok the last
at 1:18 Cannot add character and character
at 3:6 not "yet"`,
  },
  {
    name: "a test that never ends is stopped at the limit; those before it are told",
    code: "Total ← ⍢(+1)1\n",
    tests: "⍤⤙≍ 1 1 # first\n⍤⤙≍ 1 Total 1 # loops\n",
    gives: "timeout\nok first",
    timeoutMs: 3000,
  },
  {
    name: "a test that ends the program has failed",
    code: "Total ← &exit\n",
    tests: "⍤⤙≍ 1 1 # first\n⍤⤙≍ 1 Total 3 # ends\n⍤⤙≍ 1 1 # last\n",
    gives: "error\nok first\nFAIL ends: The program ended with exit status 3.",
  },
  {
    name: "tests that do not compile, or name what the program lacks, are not the reader's mistake",
    code: "Total ← /+\n",
    tests: "┌─╴test\n  ⍤⤙≍ 6 Sum 1_2_3\n└─╴\n",
    gives: "error\nFAIL tests.ua: line 2: Unknown identifier `Sum`",
  },
  {
    name: "a program that does not compile is told at its own line, without a verdict",
    setup: "Hidden ← 3\n",
    code: "Total ← /+\nTotl 1\n",
    tests: "⍤⤙≍ 6 Total 1_2_3\n",
    gives: "error\nat 2:1 Unknown identifier `Totl`",
  },
  {
    name: "a program that fails before its tests gives no verdict",
    code: 'Total ← /+\n⍤"no" 0\n',
    tests: "⍤⤙≍ 6 Total 1_2_3\n",
    gives: "error\nat 2:1 no",
  },
  {
    name: "a file without tests says so",
    code: "Total ← /+\n",
    tests: "Total 1_2\n",
    gives: "error\nFAIL tests.ua: no test ran",
  },
]);
