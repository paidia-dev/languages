import { ErrorCodes } from "@paidia/protocol";
import { expect, test } from "vitest";
import { staysHere } from "./native-server.ts";

test("the framework's own messages stay in the worker, and a request among them is answered", () => {
  const sent: unknown[] = [];
  const send = (message: unknown) => sent.push(message);
  expect(staysHere({ method: "playground/documentContext" }, send)).toBe(true);
  expect(staysHere({ id: 1, method: "textDocument/hover" }, send)).toBe(false);
  expect(staysHere({ id: 1 }, send)).toBe(false);
  expect(sent).toEqual([]);
  expect(staysHere({ id: 2, method: "playground/step" }, send)).toBe(true);
  expect(sent).toMatchObject([{ id: 2, error: { code: ErrorCodes.MethodNotFound } }]);
});
