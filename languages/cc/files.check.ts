/**
 * Checks what a C or C++ program makes of the files beside it (docs/plan.md L91), at a run and in the
 * editor, with clangd and without. Run by the checks `c-files` and `cpp-files`:
 *
 *   node languages/cc/files.check.ts <package-dir> <.c|.cpp>
 */
import { type Case, checkFiles } from "../files.check.ts";

const [, , dir, extension = ".c"] = process.argv;
const cpp = extension === ".cpp";
const header = { name: "answer.h", text: "#pragma once\nint answer(int n);\n" };
const source = {
  name: `src/answer${extension}`,
  text: '#include "../answer.h"\nint answer(int n) { return n * 2; }\n',
};
const inline = { name: "answer.h", text: "static inline int answer(int n) { return n * 2; }\n" };
const print = 'printf("%d\\n", answer(21));';
const asks = `#include <stdio.h>\n#include "answer.h"\nint main() { ${print} }\n`;

/** All that clang marks in C++, which has `#embed` since C++26. */
const EXTENSION = /^(?:at .*#embed is a Clang extension\n?)+$/;

const cases: Case[] = [
  {
    name: "a function of a header",
    code: asks,
    files: [inline],
    runs: "ok\n42",
    marks: "",
  },
  {
    name: "a header with another text",
    code: asks,
    files: [{ ...inline, text: inline.text.replace("2", "3") }],
    runs: "ok\n63",
    marks: "",
  },
  {
    name: "without the file",
    code: asks,
    files: [],
    runs: /^error\nmain\.\w+:2:10: fatal error: 'answer\.h' file not found/,
    // clangd goes on after it, and marks the name too.
    marks: /^at 2:10 'answer\.h' file not found(?:\nat 3:29 .*)?$/,
  },
  {
    name: "a function of a source that is linked, in a directory",
    code: asks,
    files: [header, source],
    runs: "ok\n42",
    marks: "",
  },
  {
    name: "an error in a header",
    code: asks,
    files: [{ name: "answer.h", text: `${inline.text}int wrong = missing;\n` }],
    runs: /answer\.h:2:13: error: use of undeclared identifier 'missing'/,
    marks: /^at 2:10? answer\.h:2: use of undeclared identifier 'missing'$/,
  },
  {
    name: "an error in a source",
    code: asks,
    files: [header, { ...source, text: `${source.text}int wrong = missing;\n` }],
    runs: new RegExp(
      `^error\\n(?:In file .*\\n)?src/answer\\${extension}:3:13: error: use of undeclared`,
    ),
  },
  {
    name: "undefined behaviour in a source",
    code: asks,
    files: [
      header,
      { ...source, text: '#include "../answer.h"\nint answer(int n) { return n / 0; }\n' },
    ],
    runs: new RegExp(`src/answer\\${extension}:2:30: runtime error: division by zero`),
  },
  {
    name: "a function that no file defines",
    code: asks,
    files: [header],
    runs: /^error\nmain\.\w+:3:\d+: error: undefined symbol: answer/,
    marks: "",
  },
  {
    name: "a text that the program opens and changes, which the next run has as it was",
    code: `#include <stdio.h>
int main() {
  FILE *f = fopen("data/a.txt", "r+");
  int c = fgetc(f);
  rewind(f);
  fputc('b', f);
  printf("%c\\n", c);
}
`,
    files: [{ name: "data/a.txt", text: "a" }],
    runs: "ok\na",
    marks: "",
  },
  {
    name: "a file with the name of one of the library",
    code: `#include <stdio.h>\n#include "stdio.h"\nint main() { printf("%d\\n", MINE); }\n`,
    files: [{ name: "stdio.h", text: "#define MINE 5\n" }],
    runs: "ok\n5",
    marks: "",
  },
  {
    name: "the bytes of a file, in the code and in a file of a directory",
    code: `#include <stdio.h>
#include "data/more.h"
const unsigned char stock[] = {
#embed "stock.txt"
};
int main() { printf("%c %d\\n", stock[4], (int)sizeof more); }
`,
    files: [
      { name: "stock.txt", text: "hello" },
      { name: "data/more.h", text: 'const unsigned char more[] = {\n#embed "a.txt"\n};\n' },
      { name: "data/a.txt", text: "abc" },
    ],
    ...(cpp ? { runs: /^ok\no 3\n/, marks: EXTENSION } : { runs: "ok\no 3", marks: "" }),
  },
  {
    name: "bytes of a file that is not there",
    code: `const unsigned char stock[] = {\n#embed "stock.txt"\n};\nint main() { return stock[0]; }\n`,
    files: [],
    runs: /^main\.\w+:2:8: fatal error: 'stock\.txt' file not found/m,
    marks: /^at 2:8 'stock\.txt' file not found/m,
  },
  {
    name: "a file with the name of the code, which is not read",
    code: asks,
    files: [inline, { name: `main${extension}`, text: "int answer(int n) { return wrong; }\n" }],
    runs: "ok\n42",
    marks: "",
  },
];
cases.push({ ...(cases[8] as Case), name: "the same again" });

await checkFiles(dir, cpp ? ".cpp" : ".c", cases, 2);
