import { expect, test } from "vitest";
import ts from "typescript";
import { positionIn } from "./positions.ts";

test("a place in what TypeScript made is the place in the source", () => {
  const source =
    "interface A {\n  x: number;\n}\n\nconst a: A = { x: 1 };\nthrow   new Error(String(a.x));\n";
  const made = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2025, sourceMap: true },
  });
  const lines = made.outputText.split("\n");
  const line = lines.findIndex((l) => l.startsWith("throw"));
  const character = (lines[line] ?? "").indexOf("new Error");
  expect(positionIn(made.sourceMapText, { line, character })).toEqual({ line: 5, character: 8 });
  expect(positionIn(made.sourceMapText, { line: 99, character: 0 })).toBeUndefined();
  expect(positionIn(undefined, { line, character })).toBeUndefined();
});
