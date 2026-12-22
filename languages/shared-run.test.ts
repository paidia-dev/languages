import type { Item } from "@paidia/protocol";
import { describe, expect, test } from "vitest";
import { Runs, type Sink, type Start } from "./shared-run.ts";

type Part = "text" | "table";

const plain = (data: string): Item => ({ kind: "text/plain", data });

/** A run that a test holds: it does nothing by itself. */
function held() {
  const runs: { sink: Sink<Part>; stopped: boolean }[] = [];
  const start: Start<Part> = (sink) => {
    const run = { sink, stopped: false };
    runs.push(run);
    return () => {
      run.stopped = true;
      sink.emit("table", [plain("so far")]);
    };
  };
  return { runs, start };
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

describe("a run that several outputs show", () => {
  test("starts once; an output that asks later gets what it missed", async () => {
    const { runs, start } = held();
    const all = new Runs<Part>(2);
    const [text, table] = [reader(), reader()];
    const first = all.read("a", "1", "text", start, text, never);
    const [run] = runs;
    run?.sink.step("solving");
    run?.sink.emit("table", [{ ...plain("one"), id: "t", op: "replace" }]);
    run?.sink.emit("table", [{ ...plain("two"), id: "t", op: "replace" }]);
    run?.sink.emit("text", [plain("words")]);
    run?.sink.end("ok");
    expect(await first).toBe("ok");
    expect(await all.read("a", "1", "table", start, table, never)).toBe("ok");
    expect(runs).toHaveLength(1);
    expect(text).toMatchObject({ items: [{ data: "words" }], steps: ["solving"] });
    expect(table.items).toMatchObject([{ data: "two" }]);
  });

  test("a second Run, or another text, ends it; its reader is told", async () => {
    const { runs, start } = held();
    const all = new Runs<Part>(2);
    const [old, fresh] = [reader(), reader()];
    const first = all.read("a", "1", "text", start, old, never);
    const second = all.read("a", "2", "text", start, fresh, never);
    expect(await first).toBe("error");
    expect(runs.map((r) => r.stopped)).toEqual([true, false]);
    expect(old.items).toEqual([plain("Stopped: the document runs again.\n")]);
    runs[0]?.sink.emit("text", [plain("late")]);
    runs[1]?.sink.end("ok");
    expect(await second).toBe("ok");
    expect(fresh.items).toEqual([]);
  });

  test("Stop ends it with what it found, which the next output shows", async () => {
    const { runs, start } = held();
    const all = new Runs<Part>(2);
    const stop = new AbortController();
    const first = all.read("a", "1", "text", start, reader(), stop.signal);
    const other = all.read("b", "1", "text", start, reader(), never);
    stop.abort();
    expect(await first).toBe("error");
    expect(runs.map((r) => r.stopped)).toEqual([true, false]);
    const table = reader();
    expect(await all.read("a", "1", "table", start, table, never)).toBe("error");
    expect(table.items).toEqual([plain("so far")]);
    runs[1]?.sink.end("ok");
    expect(await other).toBe("ok");
    expect(runs).toHaveLength(2);
  });
});
