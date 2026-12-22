import { expect, test, vi } from "vitest";
import { type Answer, Halted, type Machine, type Request } from "./machine.ts";
import { machines, printing } from "./output.ts";

const request = (text: string): Request => ({
  do: "run",
  text,
  file: "main.erl",
  stdin: "",
  argv: [],
  setup: [],
});

/** Virtual machines that answer when the test says so. */
function fakes() {
  const made: { asked: string[]; answer(a: Answer): void; fail(e: Error): void; ended: boolean }[] =
    [];
  const start = async (): Promise<Machine> => {
    const one = {
      asked: [] as string[],
      answer: (_: Answer) => {},
      fail: (_: Error) => {},
      ended: false,
    };
    made.push(one);
    return {
      ask: ({ text }: Request) => {
        one.asked.push(text);
        return new Promise<Answer>((resolve, reject) => {
          one.answer = resolve;
          one.fail = reject;
        });
      },
      stop: () => one.answer({ status: "error" }),
      end: () => {
        one.ended = true;
      },
    };
  };
  return { made, start };
}

const never = new AbortController().signal;
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a request beside one that waits has a virtual machine of its own, and one is kept", async () => {
  const { made, start } = fakes();
  const ask = machines(start, await start());
  const a = ask(request("a"), never);
  const b = ask(request("b"), never);
  await settled();
  expect(made.map((m) => m.asked)).toEqual([["a"], ["b"]]);
  made[1]?.answer({ text: "b" });
  expect(await b).toEqual({ text: "b" });
  made[0]?.answer({ text: "a" });
  expect(await a).toEqual({ text: "a" });
  await settled();
  expect(made.filter((m) => m.ended)).toHaveLength(1);
});

test("a newer request waits for the virtual machine of a stopped one", async () => {
  const { made, start } = fakes();
  const ask = machines(start, await start());
  const stop = new AbortController();
  const a = ask(request("a"), stop.signal);
  await settled();
  stop.abort();
  const b = ask(request("b"), never);
  await a;
  await settled();
  made[0]?.answer({ text: "b" });
  expect(await b).toEqual({ text: "b" });
  expect(made.map((m) => m.asked)).toEqual([["a", "b"]]);
});

test("a run waits for a listing, which ends soon", async () => {
  const { made, start } = fakes();
  const ask = machines(start, await start());
  const a = ask({ do: "core", text: "a", file: "main.erl" }, never);
  await settled();
  const b = ask(request("b"), never);
  await settled();
  made[0]?.answer({});
  await a;
  await settled();
  made[0]?.answer({ text: "b" });
  expect(await b).toEqual({ text: "b" });
  expect(made).toHaveLength(1);
});

test("at most four at once; the fifth waits its turn, and may give up", async () => {
  const { made, start } = fakes();
  const ask = machines(start, await start());
  const four = ["a", "b", "c", "d"].map((t) => ask(request(t), never));
  const stop = new AbortController();
  const gone = ask(request("gone"), stop.signal);
  const fifth = ask(request("e"), never);
  await settled();
  expect(made).toHaveLength(4);
  stop.abort();
  await expect(gone).rejects.toThrow();
  made[2]?.answer({ text: "c" });
  await settled();
  expect(made[2]?.asked).toEqual(["c", "e"]);
  for (const m of made) m.answer({});
  await Promise.all([...four, fifth]);
});

test.each([
  ["left something behind", { status: "ok", spent: true }],
  ["broke what answers", { error: "badmatch" }],
] as const)("a run that %s has the next one on a new virtual machine", async (_, answer) => {
  const { made, start } = fakes();
  const ask = machines(start, await start());
  const a = ask(request("a"), never);
  await settled();
  made[0]?.answer(answer);
  expect(await a).toEqual(answer);
  const b = ask(request("b"), never);
  await settled();
  made[1]?.answer({});
  await b;
  expect(made.map((m) => [m.asked, m.ended])).toEqual([
    [["a"], true],
    [["b"], false],
  ]);
});

test("a program that ends its virtual machine ends no other, and another is made", async () => {
  const { made, start } = fakes();
  const ask = machines(start, await start());
  const a = ask(request("a"), never);
  await settled();
  made[0]?.fail(new Halted(3));
  await expect(a).rejects.toThrow(Halted);
  const b = ask(request("b"), never);
  await settled();
  expect(made.map((m) => m.asked)).toEqual([["a"], ["b"]]);
  made[1]?.answer({});
  await b;
});

test("the last lines of a burst go out while the program runs, and an unfinished one at its end", async () => {
  const sent: unknown[] = [];
  const { write, end } = printing((items) => sent.push(...items.map((i) => i.data)));
  const [a, b] = [new TextEncoder().encode("one\n"), new TextEncoder().encode("two\nfür")];
  write("stdout", a);
  write("stdout", b.subarray(0, 6));
  write("stdout", b.subarray(6));
  await vi.waitFor(() => expect(sent).toHaveLength(2));
  end();
  expect(sent).toEqual(["one\n", "two\n", "für"].map((text) => ({ stream: "stdout", text })));
});
