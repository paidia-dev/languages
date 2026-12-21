import type { Item } from "@paidia/protocol";
import { afterEach, expect, test, vi } from "vitest";
import { printer } from "./print.ts";

afterEach(() => vi.restoreAllMocks());

function start() {
  const sent: string[] = [];
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const { print, flush } = printer((items: Item[]) => {
    for (const { data } of items) {
      const { stream, text } = data as { stream: string; text: string };
      sent.push(`${stream}: ${text}`);
    }
  });
  const taken = () => sent.splice(0);
  return { print, flush, taken, wait: (ms: number) => (now += ms) };
}

test("the first line goes out at once, and the next ones together", () => {
  const { print, flush, taken, wait } = start();
  print("stdout", "one\n");
  expect(taken()).toEqual(["stdout: one\n"]);
  print("stdout", "two\n");
  print("stdout", "three\nfo");
  expect(taken()).toEqual([]);
  wait(41);
  print("stdout", "ur\nfi");
  expect(taken()).toEqual(["stdout: two\nthree\nfour\n"]);
  flush();
  expect(taken()).toEqual(["stdout: fi"]);
});

test("a line printed after a pause does not wait", () => {
  const { print, taken, wait } = start();
  print("stdout", "one\n");
  wait(1000);
  print("stdout", "two\n");
  expect(taken()).toEqual(["stdout: one\n", "stdout: two\n"]);
});

test("the streams keep their order, and a long line does not wait for its end", () => {
  const { print, flush, taken } = start();
  print("stdout", "out");
  print("stderr", "err");
  expect(taken()).toEqual(["stdout: out"]);
  print("stderr", "x".repeat(70_000));
  expect(taken()[0]).toHaveLength("stderr: err".length + 70_000);
  flush();
  expect(taken()).toEqual([]);
});
