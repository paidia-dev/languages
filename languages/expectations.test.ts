import type { Item } from "@paidia/protocol";
import { describe, expect, test } from "vitest";
import { itemsToText } from "@paidia/core/conformance";
import { check, roomAt, type State } from "./expectations.ts";

const memory = new Uint8Array([6, 0, 0, 0, 0xff, 0xff, 2, 0, 72, 105, 0, 9]);
const labels: Record<string, number> = { total: 0, table: 4, text: 8 };

const STATE: State = {
  output: "6\n",
  exit: 3,
  register: (name) =>
    ({
      a0: { bits: 0xffff_fffen, width: 32 },
      fa1: { bits: 0x3fd0_0000_0000_0000n, width: 32, real: true },
      fa0: { bits: 0x3fd5_5555_5555_5555n, width: 64, real: true },
    })[name],
  label: (name) => {
    const address = labels[name];
    return address === undefined
      ? undefined
      : { address, room: roomAt(address, Object.values(labels), memory.length) };
  },
  read: (address, size) => memory.slice(address, address + size),
};

/** What the output `check` says of these tests, after a run that left `ran`. */
const said = async (
  tests: string,
  ran: Awaited<ReturnType<Parameters<typeof check>[1]>> = { items: [], state: STATE },
) => {
  let shown: Item[] = [];
  const { status, items } = await check(
    { tests, emit: (sent) => (shown = sent), step: () => {} },
    async () => ran,
  );
  return [status, itemsToText([...shown, ...items]).trimEnd()].join("\n");
};

describe("a page's tests of what a program left", () => {
  test("registers, memory, texts, the output and the exit status", async () => {
    expect(
      await said(`# what holds
a0 = -2   # signed
a0 = 0xfffffffe
fa0 = 0.33
total = 6
total:1 = 6, 0
table = -1, 2
table = 65535, 0x2
text = "Hi"
output = "6"
exit = 3`),
    ).toBe(
      'ok\nok signed\nok a0 = 0xfffffffe\nok fa0 = 0.33\nok total = 6\nok total:1 = 6, 0\nok table = -1, 2\nok table = 65535, 0x2\nok text = "Hi"\nok output = "6"\nok exit = 3',
    );
  });

  test("what does not hold says what came", async () => {
    expect(
      await said(
        'a0 = 3\na0 = 0x1ffffffff\nfa0 = 0.34\ntable = 1, 2\ntable = 1, 2, 3\ntext = "H"\noutput = "7"\nexit = 0\ntable = 0.5, 1\nb0 = 1\noutput = 65\na0 = "A"',
      ),
    ).toBe(`ok
FAIL a0 = 3: expected 3, got -2
FAIL a0 = 0x1ffffffff: expected 0x1ffffffff, got 0xfffffffe
FAIL fa0 = 0.34: expected 0.34, got 0.3333333333333333
FAIL table = 1, 2: expected 1, 2, got -1, 2
FAIL table = 1, 2, 3: Say how many bytes each number at \`table\` has: \`table:4 = 1, 2, 3\`.
FAIL text = "H": expected "H", got "Hi"
FAIL output = "7": expected "7", got "6\\n"
FAIL exit = 0: expected 0, got 3
FAIL table = 0.5, 1: A number with a point has 4 or 8 bytes.
FAIL b0 = 1: The program has no register or label \`b0\`.
FAIL output = 65: What a program prints is a text: \`output = "6"\`.
FAIL a0 = "A": \`a0\` holds one number.`);
  });

  test("a size that was guessed wrong is told, and a point where none can be", async () => {
    expect(await said("table = 255\ntable = 254\ntable:4 = 255\na0 = 2.0\nfa1 = 0.25")).toBe(`ok
FAIL table = 255: If a number here has 1 byte, write \`table:1 = 255\`, which holds: expected 255, got 196607
FAIL table = 254: expected 254, got 196607
FAIL table:4 = 255: expected 255, got 196607
FAIL a0 = 2.0: \`a0\` holds a whole number: write it without a point.
FAIL fa1 = 0.25: If a number here has 8 bytes, write \`fa1:8 = 0.25\`, which holds: expected 0.25, got 0`);
  });

  test("a line of another form is a mistake of the tests", async () => {
    for (const line of ["a0", "a0 = six", "a0 == 6", "a0 = 1, x", 'output = "6'])
      expect(await said(`total = 6\n${line}`)).toMatch(
        /^error\nFAIL tests.txt: line 2: a test is a line such as/,
      );
    expect(await said("# nothing")).toBe(`error\nFAIL tests.txt: no test ran`);
  });

  test("a program that did not end by itself is judged by no line", async () => {
    const range = { start: { line: 1, character: 0 }, end: { line: 1, character: 1 } };
    const fault = {
      kind: "application/vnd.playground.diagnostics+json",
      data: [{ range, message: "no" }],
    };
    expect(await said("a0 = -2", { items: [fault] })).toBe(
      `error\n${itemsToText([fault]).trimEnd()}`,
    );
    const late = { kind: "text/x-ansi", data: { stream: "stderr", text: "stopped\n" } };
    expect(await said("a0 = -2\nexit = 3", { items: [late] })).toBe("error\nFAIL a0 = -2: stopped");
  });

  test("a program that did not end by itself says why, and a warning takes the place of nothing", async () => {
    const text = (id: string, text: string) => ({
      kind: "text/x-ansi",
      id,
      data: { stream: "stderr", text: `${text}\n` },
    });
    const marked = (severity: 1 | 2, message: string) => ({
      kind: "application/vnd.playground.diagnostics+json",
      data: [
        {
          range: { start: { line: 2, character: 0 }, end: { line: 2, character: 4 } },
          severity,
          message,
        },
      ],
    });
    const checked = async (...items: Item[]) => {
      const sent: Item[] = [];
      const context = {
        tests: "a0 = 6\na1 = 7",
        emit: (some: Item[]) => sent.push(...some),
        step: () => {},
      };
      const answer = await check(context, async () => ({ items }));
      return [answer.status, itemsToText([...sent, ...answer.items]).trimEnd()].join("\n");
    };
    const warning = [text("warning", "line 3: not kept"), marked(2, "not kept")];
    expect(await checked(...warning, text("end", "\u001b[31mIt did not end.\u001b[0m"))).toBe(
      "error\nFAIL a0 = 6: It did not end.\n3:1 warning: not kept",
    );
    expect(await checked(...warning, text("end", "line 3: a fault"), marked(1, "a fault"))).toBe(
      "error\n3:1 warning: not kept\n3:1 error: a fault",
    );
  });
});
