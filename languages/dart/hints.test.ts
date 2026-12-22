import { expect, test } from "vitest";
import { hint } from "./hints.ts";

test("an error of what is not here says so, and the program's own does not", () => {
  expect(hint("Unsupported operation: RawReceivePort")).toMatch(/one isolate/);
  expect(hint("Unsupported operation: ServerSocket.bind")).toMatch(/no network/);
  expect(hint("Unsupported operation: Process.run")).toMatch(/another/);
  expect(hint("StdinException: Error getting terminal echo mode")).toMatch(/not a terminal/);
  expect(hint("NoSuchMethodError: method not found: 'fromEnvironment'")).toMatch(/constant/);
  expect(hint("Unsupported operation: Cannot add to an unmodifiable list")).toBeUndefined();
  expect(hint("Bad state: Process")).toBeUndefined();
});
