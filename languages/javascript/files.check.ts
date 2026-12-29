/**
 * Checks what a JavaScript or TypeScript program makes of the files beside it (docs/plan.md L91), at a
 * run, in a page's tests and in the editor, and what the editor marks in plain JavaScript (L118). Run by the
 * checks `javascript-files` and `typescript-files`:
 *
 *   node languages/javascript/files.check.ts <package-dir> [.ts]
 */
import { type Case, checkFiles } from "../files.check.ts";

const [, , dir, extension = ".js"] = process.argv;
const typed = extension === ".ts";
/** Leaves the types out of a text for JavaScript. */
const n = typed ? ": number" : "";
const answer = { name: `answer${extension}`, text: `export const answer = (n${n}) => n * 2;\n` };
const asks = `import { answer } from "./answer${extension}";\n`;

const cases: Case[] = [
  {
    name: "a function of a file",
    code: `${asks}console.log(answer(21));\n`,
    files: [answer],
    runs: "ok\n42",
    marks: "",
    leads: { line: 2, character: 14, to: `answer${extension} 1:14` },
  },
  {
    name: "without the file",
    code: `${asks}console.log(answer(21));\n`,
    files: [],
    runs: /^error[\s\S]*\nNo file beside the code has the name answer\.[jt]s\.$/,
    marks:
      /^at 1:24 Cannot find module '\.\/answer\.[jt]s'.*\nNo file beside the code has the name answer\.[jt]s\.$/,
  },
  {
    name: "directories, a name without its extension, JSON, and one module for all that import it",
    code: `import { count } from "./lib/a.js";
import "./lib";
import data from "./data.json" with { type: "json" };
console.log(count.n, data.name);
`,
    files: [
      { name: `lib/a${extension}`, text: `export const count = { n: 0 };\n` },
      { name: `lib/index${extension}`, text: `import { count } from "../lib/a";\ncount.n += 7;\n` },
      { name: "data.json", text: '{ "name": "é😀" }' },
    ],
    runs: "ok\n7 é😀",
    marks: "",
  },
  {
    name: "import(…), also in a circle",
    code: `export const own = 1;
const { back } = await import("./back.js");
const { default: data } = await import("./data.json", { with: { type: "json" } });
back().then((own) => console.log(own, data));
`,
    files: [
      {
        name: `back${extension}`,
        text: `export const back = async () => (await import("./main.js")).own;\n`,
      },
      { name: "data.json", text: "[3]" },
    ],
    runs: "ok\n1 [ 3 ]",
    marks: "",
  },
  {
    name: "an error that a file throws at a call",
    code: `import { fail } from "./fail.js";\n\nfail();\n`,
    files: [
      {
        name: `fail${extension}`,
        text: `\nexport function fail() {\n  throw new Error("no");\n}\n`,
      },
    ],
    runs: new RegExp(`^error\\nat 3:1 fail\\${extension}:3: Error: no$`),
    marks: "",
  },
  {
    name: "an error that a file throws at its start",
    code: `console.log(1);\nimport "./fail.js";\n`,
    files: [{ name: `fail${extension}`, text: `const a = null;\n\nthrow new Error(String(a));\n` }],
    runs: new RegExp(`^error\\nat 2:8 fail\\${extension}:3: Error: null$`),
    marks: "",
  },
  {
    name: "a file that does not parse",
    code: `console.log(1);\nimport "./wrong.js";\n`,
    files: [{ name: `wrong${extension}`, text: "let a = 1;\nlet b = ;\n" }],
    runs: `error\nat 2:8 wrong${extension}:2: Expression expected.`,
    marks: `at 2:8 wrong${extension}:2: Expression expected.`,
  },
  {
    name: "JSON that does not parse",
    code: `import data from "./data.json";\nconsole.log(data);\n`,
    files: [{ name: "data.json", text: "{" }],
    runs: /^error\nat 1:18 data\.json: /,
    marks: /^at 1:18 data\.json: Expected property name/,
  },
  {
    name: "a file that is there and cannot be imported",
    code: `import t from "./notes.txt";\nconsole.log(t);\n`,
    files: [{ name: "notes.txt", text: "Dear reader, hello world\n" }],
    runs: /^error[\s\S]*\nnotes\.txt is beside the code, but an import takes .* and \.json files only\.$/,
    marks: /^at 1:15 Cannot find module .*\nnotes\.txt is beside the code, but .* files only\.$/,
  },
  {
    name: "files that import each other",
    code: `import "./a.js";\n`,
    files: [
      { name: `a${extension}`, text: `import "./b.js";\n` },
      { name: `b${extension}`, text: `import "./a.js";\n` },
    ],
    runs: `error\nat 1:1 b${extension}: The files of a playground cannot import each other in a circle: a${extension} → b${extension} → a${extension}.`,
    marks: `at 1:1 b${extension}: The files of a playground cannot import each other in a circle: a${extension} → b${extension} → a${extension}.`,
  },
  {
    name: "an export that a file does not have",
    code: `import { other } from "./answer.js";\nconsole.log(other);\n`,
    files: [answer],
    runs: /^error/,
  },
  {
    name: "a page's tests, of code with a file and of the file",
    code: `${asks}export const twice = (n${n}) => answer(answer(n));\n`,
    files: [answer],
    tests: `import test from "node:test";
import assert from "node:assert";
import { answer as own } from "./answer.js";
test("twice", () => assert.equal(twice(1), 4));
test("own", () => assert.equal(own(1), 2));
`,
    runs: "ok\nok twice\nok own",
  },
];

if (typed)
  cases.push(
    {
      name: "a wrong use of a file's function",
      code: `${asks}answer("a");\n`,
      files: [answer],
      marks: "at 2:8 Argument of type 'string' is not assignable to parameter of type 'number'.",
    },
    {
      name: "a type error in a file",
      code: `${asks}console.log(answer(1));\n`,
      files: [{ ...answer, text: `${answer.text}const a: string = 1;\n` }],
      runs: "ok\n2",
      marks: "at 1:24 answer.ts:2: Type 'number' is not assignable to type 'string'.",
    },
    {
      name: "a type that a file gives on as if it were a value",
      code: `import { make } from "./b.ts";\nconsole.log(make().n);\n`,
      files: [
        { name: "b.ts", text: `export { Item, make } from "./a.ts";\n` },
        {
          name: "a.ts",
          text: "export interface Item { n: number }\nexport const make = (): Item => ({ n: 1 });\n",
        },
      ],
      runs: /^error/,
      marks: /^at 1:22 b\.ts:1: Re-exporting a type when 'isolatedModules' is enabled requires/,
    },
    {
      name: "files that import each other's types",
      code: `import { make } from "./a.ts";\nconsole.log(make().n);\n`,
      files: [
        {
          name: "a.ts",
          text: `import { one } from "./b.ts";\nexport interface Item { n: number }\nexport const make = (): Item => one;\n`,
        },
        {
          name: "b.ts",
          text: `import { Item } from "./a.ts";\nexport const one: Item = { n: 1 };\n`,
        },
      ],
      runs: "ok\n1",
      marks: "",
    },
    {
      name: "a file of another kind that an import names alone",
      code: `import "./style.css";\nconsole.log(1);\n`,
      files: [{ name: "style.css", text: "body { color: red }\n" }],
      runs: /^error[\s\S]*\nstyle\.css is beside the code, but /,
      marks: /^at 1:8 .*\nstyle\.css is beside the code, but /,
    },
  );
else
  cases.push(
    {
      name: "errors that keep a program from starting, and a misspelt name",
      code: `let a = [1];
let a = 2;
consle.log(a.lenght, a === {});
const wait = () => { await a; };
const o = { name: 1 };
o.names = [o.names];
for (;;) break out;
`,
      files: [],
      runs: /^error/,
      marks: `at 1:5 Cannot redeclare block-scoped variable 'a'.
at 2:5 Cannot redeclare block-scoped variable 'a'.
at 3:22 This condition will always return 'false' since JavaScript compares objects by reference, not value.
at 4:22 'await' expressions are only allowed within async functions and at the top levels of modules.
at 7:10 A 'break' statement can only jump to a label of an enclosing statement.
at 3:1 Cannot find name 'consle'. Did you mean 'console'?
at 3:14 Property 'lenght' does not exist on type 'number[]'. Did you mean 'length'?`,
    },
    {
      name: "a file that does not start",
      code: `import "./twice.js";\n`,
      files: [{ name: "twice.js", text: "let a = 1;\nlet a = 2;\n" }],
      runs: /^error/,
      marks: /^at 1:8 twice\.js:1: Cannot redeclare block-scoped variable 'a'\./,
    },
  );

await checkFiles(dir, extension, cases, typed ? 2 : 1);
