import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { clip, type Message, newest, within } from "./messages.ts";

/** A message of the sentence on `line`. */
const said = (line: number, message: string, severity = 3): Message => ({
  range: { start: { line, character: 0 }, end: { line, character: 9 } },
  severity,
  message,
});
const length = (list: Message[]) => list.reduce((n, d) => n + d.message.length, 0);
const on = (list: Message[], line: number) => list.filter((d) => d.range.start.line === line);

describe("within", () => {
  test("messages that fit stay as they are, in their order", () => {
    const list = [said(2, "b"), said(1, "a")];
    expect(within(list, 1000)).toEqual(list);
  });

  test("a long output is cut and says how much; the others and the errors stay whole", () => {
    const search = Array.from({ length: 5000 }, (_, i) => said(1, `lemma_${i} : nat -> nat`));
    const list = [...search, said(2, "0 : nat"), said(3, "no such name", 1)];
    const kept = within(list, 20_000);
    expect(length(kept)).toBeLessThan(20_000);
    expect(on(kept, 2)).toEqual([said(2, "0 : nat")]);
    expect(on(kept, 3)).toEqual([said(3, "no such name", 1)]);
    const shown = on(kept, 1);
    expect(shown[0]).toEqual(search[0]);
    expect(shown.at(-1)?.message).toBe(
      `[${5000 - (shown.length - 1)} more messages of this command not shown]`,
    );
  });

  test("an error of the command that is cut comes before its output", () => {
    const list = [
      ...Array.from({ length: 1000 }, () => said(1, "x".repeat(100))),
      said(1, "bad", 1),
    ];
    expect(within(list, 5000)[0]).toEqual(said(1, "bad", 1));
  });

  test("one message too long by itself is cut at the end of a line", () => {
    const [only, ...rest] = within([said(1, "a line\n".repeat(5000))], 2000);
    expect(rest).toEqual([]);
    expect(only?.message).toMatch(/^(a line\n)+\[\d+ more characters not shown\]$/);
    expect(only?.message.length).toBeLessThan(2100);
  });

  test("of too many commands the last are counted, never one with an error", () => {
    const list = Array.from({ length: 1000 }, (_, i) => said(i, "y".repeat(50)));
    const kept = within([...list, said(1000, "late", 1), said(1001, "z")], 10_000);
    expect(kept).toContainEqual(said(1000, "late", 1));
    expect(kept.at(-1)).toEqual(said(1001, "[982 more commands' messages are not shown]"));
    expect(length(kept)).toBeLessThan(10_000);
  });
});

test("clip cuts at the end of a line, and a text of one line where it must", () => {
  expect(clip("short", 10)).toBe("short");
  expect(clip("one\ntwo\nthree", 9)).toBe("one\ntwo\n[5 more characters not shown]");
  expect(clip("abcdef", 5)).toBe("abcde[1 more character not shown]");
});

describe("newest", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  test("hands on the first at once, then the newest once in a while, and what waits on demand", () => {
    const got: number[] = [];
    const it = newest<number>(100, (n) => got.push(n));
    for (const n of [1, 2, 3]) it.push(n);
    expect(got).toEqual([1]);
    vi.advanceTimersByTime(100);
    expect(got).toEqual([1, 3]);
    it.push(4);
    it.flush();
    it.flush();
    expect(got).toEqual([1, 3, 4]);
    it.push(5);
    it.stop();
    vi.advanceTimersByTime(1000);
    expect(got).toEqual([1, 3, 4]);
    it.push(6);
    expect(got).toEqual([1, 3, 4, 6]);
  });
});
