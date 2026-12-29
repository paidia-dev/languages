/**
 * Checks what a page's tests say of a message: the text in a language, a failure with both texts, and lines that
 * are no test. Run by the `messageformat-tests` check:
 *
 *   node languages/messageformat/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

const PLURAL =
  ".input {$count :number}\n.match $count\none {{{$name} ma {$count} plik.}}\n* {{{$name} ma {$count} plików.}}\n";

await checkTests(process.argv[2], ".mf2", [
  {
    name: "languages, values with a space, a failure, and marks for the direction, which do not count",
    code: PLURAL,
    tests: `# a note
pl count=1 name="Ada L." => Ada L. ma 1 plik.
pl count=2 name=Ada => Ada ma 2 pliki.
pl ar count=1 name=Ada => Ada ma 1 plik.
count=1
xx_y count=1 => Ada ma 1 plik.
`,
    gives: `ok
ok pl count=1 name="Ada L."
FAIL pl count=2 name=Ada: expected Ada ma 2 pliki., got Ada ma 2 plików.
ok pl ar count=1 name=Ada
FAIL count=1: A test is a line such as \`pl count=2 => Masz 2 pliki.\`
FAIL xx_y count=1: “xx_y” names no language. Write it as in en, pt-BR or zh-Hant, and a value as in name=Ada.`,
  },
  {
    name: "a message with a mistake has no verdict",
    code: "Hi {$name",
    tests: "en name=Ada => Hi Ada\n",
    gives: "error\nat 1:9 `}` is missing here.",
  },
]);
