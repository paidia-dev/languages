import { expect, test, vi } from "vitest";
import { type Answer, Halted, type Machine, type Request } from "./machine.ts";
import { checker, machines, written } from "./output.ts";

const request = (text: string): Request => ({
  do: "run",
  text,
  file: "main.erl",
  stdin: "",
  argv: [],
  setup: [],
});

/** Virtual machines that answer when the test says so. */
function fakes(light = false) {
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
      end: () => {
        one.ended = true;
      },
      light,
    };
  };
  const seen = () => made.map((m) => `${m.asked.join(" ")}${m.ended ? " ended" : ""}`);
  return { made, start, seen };
}

const never = new AbortController().signal;
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a virtual machine ends with its run, and the next one starts then", async () => {
  const { made, start, seen } = fakes();
  const ask = machines(start, await start());
  const a = ask(request("a"), never);
  await settled();
  expect(seen()).toEqual(["a"]);
  made[0]?.answer({ status: "ok", text: "a" });
  expect(await a).toEqual({ status: "ok", text: "a" });
  expect(seen()).toEqual(["a ended", ""]);
  void ask(request("b"), never);
  await settled();
  expect(seen()).toEqual(["a ended", "b"]);
});

test("a listing leaves its virtual machine for the next request, which waits for it", async () => {
  const { made, start, seen } = fakes();
  const ask = machines(start, await start());
  const a = ask({ ...request("a"), do: "core" }, never);
  await settled();
  const b = ask(request("b"), never);
  await settled();
  expect(seen()).toEqual(["a"]);
  made[0]?.answer({});
  await a;
  await settled();
  expect(seen()).toEqual(["a b"]);
  made[0]?.answer({});
  await b;
});

test("a listing nobody waits for is ended where another virtual machine starts sooner", async () => {
  const { start, seen } = fakes(true);
  const ask = machines(start, await start());
  const stop = new AbortController();
  const a = ask({ ...request("a"), do: "core" }, stop.signal);
  await settled();
  stop.abort();
  await expect(a).rejects.toThrow("aborted");
  expect(seen()).toEqual(["a ended", ""]);
});

test("a Stop ends a run that never answers, and no other", async () => {
  const { made, start, seen } = fakes();
  const ask = machines(start, await start());
  const stop = new AbortController();
  const a = ask(request("a"), stop.signal);
  const b = ask(request("b"), never);
  await settled();
  expect(seen()).toEqual(["a", "b"]);
  stop.abort();
  await expect(a).rejects.toThrow("aborted");
  expect(seen()).toEqual(["a ended", "b", ""]);
  made[1]?.answer({ text: "b" });
  expect(await b).toEqual({ text: "b" });
  // One waits already for the next request.
  expect(seen()).toEqual(["a ended", "b ended", ""]);
});

test("a fifth request at once waits for the first that ends", async () => {
  const { made, start, seen } = fakes();
  const ask = machines(start, await start());
  const four = ["a", "b", "c", "d"].map((text) => ask(request(text), never));
  await settled();
  const fifth = ask(request("e"), never);
  await settled();
  expect(seen()).toEqual(["a", "b", "c", "d"]);
  made[2]?.answer({});
  await settled();
  expect(seen()).toEqual(["a", "b", "c ended", "d", "e"]);
  for (const m of made) m.answer({});
  await Promise.all([...four, fifth]);
});

test("a virtual machine that ends by itself fails its run, and another is made", async () => {
  const { made, start, seen } = fakes();
  const ask = machines(start, await start());
  const a = ask(request("a"), never);
  await settled();
  made[0]?.fail(new Halted(3));
  await expect(a).rejects.toThrow("ended with status 3");
  expect(seen()).toEqual(["a ended", ""]);
});

test("one that did not start is tried again by the request that needs it, which hears why", async () => {
  const { made, start } = fakes();
  const first = await start();
  let tries = 0;
  const ask = machines(async () => {
    tries++;
    throw new Error("no memory");
  }, first);
  const a = ask(request("a"), never);
  await settled();
  made[0]?.answer({});
  await a;
  await settled();
  expect(tries).toBe(1);
  await expect(ask(request("b"), never)).rejects.toThrow("no memory");
  expect(tries).toBe(2);
});

test("a character cut between two writes comes whole", () => {
  const print = vi.fn();
  const write = written(print);
  const bytes = new TextEncoder().encode("für");
  write("stdout", bytes.subarray(0, 2));
  write("stderr", bytes);
  write("stdout", bytes.subarray(2));
  expect(print.mock.calls).toEqual([
    ["stdout", "f"],
    ["stderr", "für"],
    ["stdout", "ür"],
  ]);
});

test("the editor's virtual machine stays, and one that ended is followed by a new one", async () => {
  const { made, start, seen } = fakes();
  const ask = checker(start, await start());
  const [a, b, c] = ["a", "b", "c"].map((text) => ask(request(text)));
  await settled();
  made[0]?.answer({ status: "ok" });
  expect(await a).toEqual({ status: "ok" });
  await settled();
  made[0]?.fail(new Halted("no memory"));
  expect((await b)?.diagnostics).toMatchObject([{ line: 1, message: "no memory" }]);
  await settled();
  expect(seen()).toEqual(["a b ended", "c"]);
  made[1]?.answer({ status: "ok" });
  expect(await c).toEqual({ status: "ok" });
});
