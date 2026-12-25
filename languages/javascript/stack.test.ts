import ts from "typescript";
import { expect, test } from "vitest";
import { callsIn, Source } from "./stack.ts";

const URL = "blob:null/1f0c";
const thrown = (lines: string[]) =>
  Object.assign(new RangeError("division by zero"), { stack: lines.join("\n") });

test("the calls are read from a stack of each engine", () => {
  const read = (lines: string[]) =>
    callsIn(thrown(lines), URL).map((c) => `${c.name}:${c.at.line}:${c.at.character}`);
  expect(
    read([
      "RangeError: division by zero",
      `    at divide (${URL}:2:39)`,
      `    at new Foo (${URL}:3:28)`,
      "    at Array.map (<anonymous>)",
      "    at run (https://site.example/run.js:9:1)",
      `    at async t (${URL}:7:24)`,
      `    at async ${URL}:8:124`,
      `    at ${URL}:8:1`,
    ]),
  ).toEqual(["divide:1:38", "new Foo:2:27", "t:6:23", ":7:123", ":7:0"]);
  // Firefox.
  expect(
    read([`divide@${URL}:2:39`, `deep/<@${URL}:6:37`, `async*t@${URL}:7:30`, `@${URL}:8:130`, ""]),
  ).toEqual(["divide:1:38", "deep:5:36", "t:6:29", ":7:129"]);
  // Safari.
  expect(read([`divide@${URL}:2:53`, "map@[native code]", `module code@${URL}:8:24`])).toEqual([
    "divide:1:52",
    ":7:23",
  ]);
  // The constructors of the error's own class are none of them.
  class Wrong extends RangeError {}
  const stack = [`Wrong@${URL}:2:1`, `boom@${URL}:5:28`, `@${URL}:7:1`].join("\n");
  const wrong = Object.assign(new Wrong("no"), { stack });
  expect(callsIn(wrong, URL).map((c) => c.name)).toEqual(["boom", ""]);
  wrong.stack = `Error: no\n    at new Wrong (${URL}:3:5)\n    at boom (${URL}:5:28)`;
  expect(callsIn(wrong, URL).map((c) => c.name)).toEqual(["boom"]);
  // Anything can be thrown.
  for (const one of [null, "text", { stack: 5 }]) expect(callsIn(one, URL)).toEqual([]);
});

test("a call is told by the reader's lines, and the mark is at the innermost of them", () => {
  const setup = "const divide = (n: number) => { throw new RangeError('division by zero'); };\n";
  const code = "// a comment\ndivide(1);  \n";
  const text = `${setup}${code}divide(2);\n`;
  const { sourceMapText } = ts.transpileModule(text, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2025,
      sourceMap: true,
    },
  });
  const [firstLine, codeEnd] = [1, setup.length + code.length - 1];
  const language = { id: "typescript", extension: ".ts" } as const;
  const source = new Source({ text, firstLine, codeEnd } as never, language, sourceMapText);
  // TypeScript puts a line of its own first.
  const error = thrown([`divide@${URL}:2:31`, `@${URL}:4:1`, `@${URL}:5:1`]);
  expect(source.report(error, URL)).toBe(
    [
      "RangeError: division by zero",
      "    at divide (setup.ts:1:39)",
      "    at main.ts:2:1",
      "    at after.ts:1:1",
    ].join("\n"),
  );
  expect(source.markCall(callsIn(error, URL), "no")).toMatchObject({
    range: { start: { line: 2, character: 0 }, end: { line: 2, character: 10 } },
    source: "typescript",
  });
  expect(source.markCall(callsIn(error, URL).slice(2), "no")).toBeUndefined();
});
