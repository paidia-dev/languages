import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { bounded, clip, type Message, newest, newestOfEach, within } from "./messages.ts";

/** A message of the sentence on `line`. */
const said = (line: number, message: string, severity = 3): Message => ({
  range: { start: { line, character: 0 }, end: { line, character: 9 } },
  severity,
  message,
});
const length = (list: Message[]) => list.reduce((n, d) => n + d.message.length, 0);
/** What a remote counts: the bytes of the JSON. */
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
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

  test("a long message after a short one is cut too, and what follows is counted", () => {
    const long = "a line\n".repeat(5000);
    const kept = within([said(1, "short"), said(1, long), said(1, "z")], 2000);
    expect(kept.map((d) => d.message)).toEqual([
      "short",
      expect.stringMatching(/^(a line\n)+\[\d+ more characters not shown\]$/),
      "[1 more message of this command not shown]",
    ]);
    expect(length(kept)).toBeGreaterThan(1500);
    expect(length(kept)).toBeLessThan(2100);
  });

  test("of too many commands the last are counted, never one with an error", () => {
    const list = Array.from({ length: 1000 }, (_, i) => said(i, "y".repeat(50)));
    const kept = within([...list, said(1000, "late", 1), said(1001, "z")], 10_000);
    expect(kept).toContainEqual(said(1000, "late", 1));
    // Each is about 150 bytes of JSON, so that the room holds 65 of them.
    expect(kept.at(-1)).toEqual(said(1001, "[937 more commands' messages are not shown]"));
    expect(bytes(kept)).toBeLessThan(10_200);
  });

  test("the limit is of the bytes that are sent, not of the characters", () => {
    for (const [character, most] of [
      ["a", 9000],
      ["\u2500", 3100],
      ["\u001b", 1600],
      ["\u{1d53c}", 4600],
    ] as const) {
      const list = [said(1, `${character.repeat(60)}\n`.repeat(500)), said(2, "late")];
      const kept = within(list, 10_000);
      expect(bytes(kept)).toBeLessThan(10_100);
      expect(bytes(kept)).toBeGreaterThan(9000);
      expect(length(kept)).toBeLessThan(most + 1000);
      expect(on(kept, 2)).toEqual([said(2, "late")]);
    }
  });
});

test("clip cuts at the end of a line, and a text of one line where it must", () => {
  expect(clip("short", 10)).toBe("short");
  expect(clip("one\ntwo\nthree", 11)).toBe("one\ntwo\n[5 more characters not shown]");
  expect(clip("abcdef", 5.4)).toBe("abcde[1 more character not shown]");
  // One that is two of JavaScript's characters is never cut in two.
  for (let most = 0; most < 12; most++)
    expect(clip("\u{1d53c}\u{1d53d}\u{1d53e}", most)).toMatch(
      /^\P{Surrogate}*\[\d more characters not shown\]$/u,
    );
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

test("the newest of each key, some at once and the others in turn", () => {
  vi.useFakeTimers();
  const handed: string[] = [];
  const paced = newestOfEach<string, number>({ burst: 2, every: 100 }, (key, value) =>
    handed.push(key + value),
  );
  for (const n of [1, 2]) for (const key of ["a", "b", "c"]) paced.push(key, n);
  expect(handed).toEqual(["a1", "b1"]);
  vi.advanceTimersByTime(100);
  expect(handed).toEqual(["a1", "b1", "c2"]);
  paced.push("d", 1, true);
  expect(handed.pop()).toBe("d1");
  paced.forget("a");
  vi.advanceTimersByTime(1000);
  expect(handed).toEqual(["a1", "b1", "c2", "b2"]);
  vi.useRealTimers();
});

describe("bounded", () => {
  test("hands on what fits as it comes, and says how much more there was", () => {
    let said = "";
    const output = bounded(10, (_, text) => {
      said += text;
    });
    output.print("stdout", "12345");
    expect(said).toBe("12345");
    // A line break is two bytes of JSON.
    output.print("stderr", "\n67890");
    output.print("stdout", "abc");
    output.end();
    expect(said).toBe("12345\n678\n[5 more characters not shown]\n");
  });
});
