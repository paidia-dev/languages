/**
 * Checks an exercise on a text (worker.ts, `verdicts`), whose tests are the text as its author would have
 * it. Run by the `english-tests` check:
 *
 *   node languages/english/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

const RIGHT = "We must address this separately. The colour is grey, says Mr. Quillby.\n";
const there = (n: number) => `FAIL The text is still there: ${n} of its 12 words are there.`;

await checkTests(process.argv[2], ".txt", [
  {
    name: "another way to put it is right too; what is found in the author's own text counts for nothing",
    code: "This we must address separately. The colour is grey, says Mr. Quillby.\n",
    tests: RIGHT,
    gives: "ok\nok The text is still there\nok Nothing is left to correct",
  },
  {
    name: "a mistake is left",
    code: "We must adress this separately. The the colour is grey, says Mr. Quillby.\n",
    tests: RIGHT,
    gives: "ok\nok The text is still there\nFAIL Nothing is left to correct: “adress”, “The the”",
  },
  {
    name: "a text that is gone is not corrected",
    code: "\n",
    tests: RIGHT,
    gives: `ok\n${there(0)}\nok Nothing is left to correct`,
  },
  {
    name: "nor is another one",
    code: "The ferry leaves at eight.\n",
    tests: RIGHT,
    gives: `ok\n${there(1)}\nok Nothing is left to correct`,
  },
  {
    name: "a mistake in a hidden line is not the reader's",
    setup: "This is teh task.\n",
    code: RIGHT,
    tests: RIGHT,
    gives: "ok\nok The text is still there\nok Nothing is left to correct",
  },
]);
