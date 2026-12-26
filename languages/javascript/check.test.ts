import ts from "typescript";
import { expect, test } from "vitest";
import { Checks } from "../checks.ts";
import { inBlock, testRunner } from "./check.ts";
import { inspect } from "./inspect.ts";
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

/** What `node:test` of ours says of the tests that `register` gives it. */
async function verdicts(
  // biome-ignore lint/suspicious/noExplicitAny: the tests use it as JavaScript does.
  register: (test: any) => void,
) {
  const checks = new Checks({ emit: () => {}, step: () => {} });
  const runner = testRunner(checks);
  runner.run = async (body, name) => {
    try {
      await body(runner.context(name));
      return undefined;
    } catch (error) {
      return { message: (error as Error).message };
    }
  };
  register(runner.test);
  await runner.ended();
  checks.close("tests.js");
  return checks.verdicts.map(({ name, message, skipped }) => {
    if (skipped !== undefined) return `${name} SKIP ${skipped}`;
    return message ? `${name}: ${message}` : name;
  });
}

test("a todo runs and does not count, in each form of Node.js", async () => {
  const ran: string[] = [];
  const failing = (name: string) => () => {
    ran.push(name);
    throw new Error("not yet");
  };
  const said = await verdicts((test) => {
    test("option", { todo: true }, failing("option"));
    test("why", { todo: "later" }, failing("why"));
    test.todo("method", failing("method"));
    test.todo("a plan");
    test.describe("group", { todo: true }, () => test.it("inner", failing("inner")));
    test("counts", { todo: false }, failing("counts"));
    test("asserts", (t: { assert: { equal(a: unknown, b: unknown): void } }) =>
      t.assert.equal(1, 1));
    test.skip("skipped", failing("skipped"));
    test("slow", { skip: "too slow" }, failing("slow"));
    test.describe
      .skip("whole", () => test.it("never", failing("never")));
  });
  expect(ran).toEqual(["option", "why", "method", "inner", "counts"]);
  expect(said).toEqual([
    "option SKIP todo",
    "why SKIP todo: later",
    "method SKIP todo",
    "a plan SKIP todo",
    "group › inner SKIP todo",
    "counts: not yet",
    "asserts",
    "skipped SKIP ",
    "slow SKIP too slow",
    "whole SKIP ",
  ]);
});

test("a file of todos alone has run", async () => {
  const todo = async () => await verdicts((test) => test.todo("later", () => {}));
  expect(await todo()).toEqual(["later SKIP todo"]);
  expect(await verdicts(() => {})).toEqual(["tests.js: no test ran"]);
});

test("a test can print what it is given", async () => {
  let text = "";
  const said = await verdicts((test) =>
    test("prints", (t: object) => {
      text = inspect(t);
    }),
  );
  expect(said).toEqual(["prints"]);
  expect(text).toContain("t.plan]");
});

test("what a playground's tests lack says so by its name", async () => {
  const said = await verdicts((test) => {
    test("plan", (t: { plan(n: number): void }) => t.plan(1));
    test("mock", (t: { mock: { fn(): void } }) => t.mock.fn());
    test("option", { plan: 2 }, () => {});
    test("hook", () => test.beforeEach(() => {}));
  });
  expect(said).toEqual([
    "plan: A playground's tests have no t.plan.",
    "mock: A playground's tests have no t.mock.",
    "option: A playground's tests have no option plan.",
    "hook: A playground's tests have no beforeEach.",
  ]);
});
