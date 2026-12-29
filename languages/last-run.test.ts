import type { ProduceContext } from "@paidia/worker";
import { expect, test } from "vitest";
import { type Given, LastRuns, type Read } from "./last-run.ts";

/** A request for the text, with the input text of the page and the lines that a reader types. */
const asked = (text: string, stdin = "", typed: string[] = []) => {
  const lines = stdin ? stdin.split("\n") : [...typed];
  const input = async () => lines.shift() ?? null;
  return { document: { uri: "a", text }, stdin, input } as unknown as ProduceContext;
};
const readAll = async (_: Given, read: Read) => {
  const lines: string[] = [];
  for (let line = await read(); line !== null; line = await read()) lines.push(line);
  return lines;
};

test("an output after the run reads what the run read, and else the page's text", async () => {
  const runs = new LastRuns<never>();
  const run = async (given: Given, read: Read) => ({ answer: await readAll(given, read) });
  expect(await runs.run(asked("one", "", ["typed"]), run)).toEqual(["typed"]);
  expect(await runs.again(asked("one", "of the page"), readAll)).toEqual(["typed"]);
  expect(await runs.again(asked("other", "of the page"), readAll)).toEqual(["of the page"]);
});
