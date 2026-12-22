import type { Item } from "@paidia/protocol";
import { describe, expect, test } from "vitest";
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

  test("Stop ends it and no other; the next request, for any output, starts another", async () => {
    const { runs, all } = held();
    const stop = new AbortController();
    const first = all.read("a", ONE, "text", reader(), stop.signal);
    const other = all.read("b", ONE, "text", reader(), never);
    stop.abort();
    const table = reader();
    const pressed = all.read("a", ONE, "table", table, never);
    expect(await first).toBe("error");
    expect(runs.map((r) => r.stopped)).toEqual([true, false, false]);
    for (const run of runs) run.sink.end("ok");
    expect(await Promise.all([other, pressed])).toEqual(["ok", "ok"]);
    expect(table.items).toEqual([]);
  });
});
