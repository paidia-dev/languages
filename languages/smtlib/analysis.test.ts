import { expect, test } from "vitest";
import { analyse } from "./analysis.ts";
import { type Context, Ended, type Engine } from "./engine.ts";

test("a check that fails says why the editor shows nothing", () => {
  const failing = (error: Error): Engine => ({
    version: "0",
    open: () =>
      ({
        evaluate: () => {
          throw error;
        },
        close: () => {},
      }) as unknown as Context,
  });
  const shown = (error: Error) => analyse(failing(error), "\n(push)").diagnostics;
  const range = { start: { line: 1, character: 0 }, end: { line: 1, character: 6 } };
  expect(shown(new Ended("out of memory"))).toMatchObject([
    { range, severity: 1, message: "out of memory" },
  ]);
  expect(shown(new RangeError("too deep"))).toMatchObject([
    { range, severity: 2, message: "the editor cannot check this script: RangeError: too deep" },
  ]);
});
