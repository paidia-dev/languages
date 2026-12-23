import ts from "typescript";
import { expect, test } from "vitest";
import { inBlock } from "./check.ts";
import type { Import } from "./library.ts";

const importsOf = (js: string): Import[] =>
  ts.preProcessFile(js, true, false).importedFiles.map(({ fileName, pos, end }) => ({
    specifier: fileName,
    start: pos,
    end: end + 2,
  }));

test("the imports of the tests become ones that a block takes, and every line keeps its number", () => {
  const js = [
    "import { test as check,",
    "  it, // both",
    '} from "node:test";',
    'import assert, { equal } from "node:assert"; import * as all from "x";',
    'import "y";',
    'const later = import("z");',
    'check("a", () => equal(1, 1));',
  ].join("\n");
  expect(inBlock(js, importsOf(js)).split("\n")).toEqual([
    'const { test: check, it, } = await import("node:test"); const { default: assert, equal } = await import("node:assert"); const all = await import("x"); await import("y"); ',
    "",
    "",
    "",
    "",
    'const later = import("z");',
    'check("a", () => equal(1, 1));',
  ]);
  expect(inBlock("test();", [])).toBe(" test();");
});
