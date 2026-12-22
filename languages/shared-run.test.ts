import type { Item } from "@paidia/protocol";
import { afterEach, describe, expect, test, vi } from "vitest";
import { Runs, type Sink, type Start } from "./shared-run.ts";

type Part = "text" | "table";
interface Input {
  text: string;
  argv?: string[];
}

const plain = (data: string): Item => ({ kind: "text/plain", data });

/** Runs that a test holds: they do nothing by themselves. */
function held() {
  const runs: { sink: Sink<Part>; stopped: boolean }[] = [];
  const all = new Runs<Part, Input>(
    ["text", "table"],
    (): Start<Part> => (sink) => {
      const run = { sink, stopped: false };
      runs.push(run);
      return () => {
        run.stopped = true;
        sink.emit("table", [plain("so far")]);
      };
    },
  );
  return { runs, all };
}

function reader() {
  const items: Item[] = [];
  const steps: string[] = [];
  return {
    items,
    steps,
    emit: (more: Item[]) => void items.push(...more),
    step: (name: string) => void steps.push(name),
  };
}

const never = new AbortController().signal;
const ONE = { text: "one" };

afterEach(() => void vi.useRealTimers());

describe("a run that several outputs show", () => {
  test("starts once; an output that asks later gets what it missed", async () => {
    const { runs, all } = held();
    const [text, table] = [reader(), reader()];
    const first = all.read("a", ONE, "text", text, never);
    const [run] = runs;
    run?.sink.step("solving");
    run?.sink.emit("table", [{ ...plain("one"), id: "t", op: "replace" }]);
    run?.sink.emit("table", [{ ...plain("two"), id: "t", op: "replace" }]);
    run?.sink.emit("text", [plain("words")]);
    run?.sink.end("ok");
    expect(await first).toBe("ok");
    expect(await all.read("a", { ...ONE }, "table", table, never)).toBe("ok");
    expect(runs).toHaveLength(1);
    expect(text).toMatchObject({ items: [{ data: "words" }], steps: ["solving"] });
    expect(table.items).toMatchObject([{ data: "two" }]);
  });

  test.each([
    ["the same output again", ONE, "text"],
    ["another text", { text: "two" }, "table"],
    ["other arguments", { ...ONE, argv: ["0"] }, "table"],
  ] as const)("%s ends it and starts another; its reader is told", async (_, input, part) => {
    const { runs, all } = held();
    const [old, fresh] = [reader(), reader()];
    const first = all.read("a", ONE, "text", old, never);
    const second = all.read("a", { ...input } as Input, part, fresh, never);
    expect(await first).toBe("error");
    expect(runs.map((r) => r.stopped)).toEqual([true, false]);
    expect(old.items).toEqual([plain("Stopped: the document runs again.\n")]);
    runs[0]?.sink.emit(part, [plain("late")]);
    runs[1]?.sink.end("ok");
    expect(await second).toBe("ok");
    expect(fresh.items).toEqual([]);
  });

  test("Stop ends it with what it found, which the next output shows, but no later press", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const { runs, all } = held();
    const stop = new AbortController();
    const first = all.read("a", ONE, "text", reader(), stop.signal);
    const other = all.read("b", ONE, "text", reader(), never);
    stop.abort();
    expect(await first).toBe("error");
    expect(runs.map((r) => r.stopped)).toEqual([true, false]);
    vi.advanceTimersByTime(900);
    const table = reader();
    expect(await all.read("a", ONE, "table", table, never)).toBe("error");
    expect(table.items).toEqual([plain("so far")]);
    runs[1]?.sink.end("ok");
    expect(await other).toBe("ok");
    expect(runs).toHaveLength(2);

    const again = new AbortController();
    const third = all.read("a", ONE, "text", reader(), again.signal);
    again.abort();
    await third;
    vi.advanceTimersByTime(1100);
    const pressed = reader();
    const fourth = all.read("a", ONE, "table", pressed, never);
    expect(runs).toHaveLength(4);
    runs[3]?.sink.end("ok");
    expect(await fourth).toBe("ok");
    expect(pressed.items).toEqual([]);
  });

  test("the first output is never that of a stopped run", async () => {
    const { runs, all } = held();
    const stop = new AbortController();
    const table = all.read("a", ONE, "table", reader(), stop.signal);
    stop.abort();
    expect(await table).toBe("error");
    const text = reader();
    const pressed = all.read("a", ONE, "text", text, never);
    expect(runs).toHaveLength(2);
    runs[1]?.sink.end("ok");
    expect(await pressed).toBe("ok");
  });
});
