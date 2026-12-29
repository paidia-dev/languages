/**
 * Checks what a Python program makes of the files beside it (docs/plan.md L91), at a run and in the
 * editor. Run by the `python-files` check:
 *
 *   node languages/python/files.check.ts <package-dir>
 */
import { checkFiles } from "../files.check.ts";

const answer = { name: "answer.py", text: "def answer(n: int) -> int:\n    return n * 2\n" };
const reads = 'print(open("data/a.txt").read())';

await checkFiles(process.argv[2], ".py", [
  {
    name: "a function of a file",
    code: "from answer import answer\n\nprint(answer(21))\n",
    files: [answer],
    runs: "ok\n42",
    marks: "",
    leads: { line: 3, character: 8, to: "answer.py 1:5" },
  },
  {
    name: "without the file",
    code: "from answer import answer\n\nprint(answer(21))\n",
    files: [],
    runs: "error\nat 1:1 ModuleNotFoundError: No module named 'answer'",
    marks:
      "at 1:6 Cannot resolve imported module `answer`\nThis playground has Python's standard library, and no other.",
  },
  {
    name: "a wrong use of a file's function",
    code: 'from answer import answer\n\nanswer("a") + 1\n',
    files: [answer],
    runs: /^error\nat 3:1 TypeError: can only concatenate/,
    marks:
      'at 3:8 Argument to function `answer` is incorrect: Expected `int`, found `Literal["a"]`',
  },
  {
    name: "a package, a text, and a file with the name of a module of the standard library",
    code: `import random, shapes.round\n\nprint(random.mine, shapes.round.area(2))\n${reads}\n`,
    files: [
      { name: "random.py", text: "mine = 7\n" },
      {
        name: "shapes/round.py",
        text: "from math import pi\n\ndef area(r):\n    return int(pi * r)\n",
      },
      { name: "data/a.txt", text: "é😀" },
    ],
    runs: "ok\n7 6\né😀",
    marks: "",
  },
  {
    name: "the next program has the standard library, and no file of the last",
    code: "import os, random, tempfile\n\nprint(random.randint(1, 1), os.listdir())\n",
    files: [],
    runs: "ok\n1 []",
    marks: "",
  },
  {
    name: "a file with the name of the code, which is not read",
    code: "import main\nprint(main.x)\n",
    files: [{ name: "main.py", text: "x = 5\n" }],
    runs: "error\nat 1:1 ModuleNotFoundError: No module named 'main'",
    marks: /^at 2:7 .*`main` has no member `x`/,
  },
  {
    name: "an error in a file",
    code: "import os\nimport answer\n",
    files: [{ name: "answer.py", text: "x = 1\ny: int = 'a'\nraise ValueError(x)\n" }],
    runs: "error\nat 2:1 answer.py:3: ValueError: 1",
    marks: 'at 2:8 answer.py:2: Object of type `Literal["a"]` is not assignable to `int`',
  },
  {
    name: "a file that is no Python",
    code: "print(1)\nimport answer\n",
    files: [{ name: "answer.py", text: "x = 1\ndef\n" }],
    runs: "error\n1\nat 2:1 answer.py:2: SyntaxError: invalid syntax",
    marks: /^at 2:8 answer\.py:2: Expected an identifier/,
  },
  {
    name: "a session, its first cell",
    session: "s",
    code: 'import answer\nopen("notes.txt", "a").write("!")\nanswer.answer(21)\n',
    files: [answer, { name: "notes.txt", text: "a" }],
    runs: /^ok/,
  },
  {
    name: "a session, a file changed: it is imported again, and what the program wrote stays",
    session: "s",
    code: 'import answer\nprint(answer.answer(21), open("notes.txt").read())\n',
    files: [
      { name: "answer.py", text: "def answer(n):\n    return n * 3\n" },
      { name: "notes.txt", text: "a" },
    ],
    runs: "ok\n63 a!",
  },
  {
    name: "a page's tests of code with a file",
    code: "from answer import answer\n",
    files: [answer],
    tests: "def test_answer():\n    assert answer(21) == 42\n",
    runs: "ok\nok test_answer",
  },
]);
