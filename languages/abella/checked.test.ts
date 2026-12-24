import { describe, expect, it } from "vitest";
import { type Checked, Documents, stepping } from "./checked.ts";
import { type Engine, Fault, type Mark, type Outcome } from "./engine.ts";

/**
 * A prover whose state is the list of the commands it ran: `bad.` fails, `deep.` ends it in the
 * middle, `slow.` takes more than 100 ms.
 */
class Fake {
  generation = 1;
  ran: string[] = [];
  start = () => [] as unknown as Mark;
  scan(text: string) {
    const commands: [number, number, number, number][] = [];
    for (const m of text.matchAll(/\w+\./g)) commands.push([m.index, m.index + m[0].length, 1, 0]);
    return { commands, error: null };
  }
  run(_files: string, mark: Mark, { text }: { text: string }, ms: number) {
    this.ran.push(text);
    if (text === "deep.") throw new Fault(new RangeError("Maximum call stack size exceeded"));
    const failed = (kind: string): { outcome: Outcome; mark: Mark } => ({
      outcome: { status: "failed", said: [], kind, message: kind },
      mark,
    });
    if (text === "bad.") return failed("error");
    if (text === "slow." && ms < 100) return failed("time");
    const after = [...(mark as unknown as string[]), text] as unknown as Mark;
    return { outcome: { status: "done", said: [] } as Outcome, mark: after };
  }
  ready = async () => {};
  restart = async () => {
    this.generation++;
  };
}

const start = () => {
  const fake = new Fake();
  return { fake, documents: new Documents(fake as unknown as Engine) };
};
const all = (checked: Checked, ms = 1000) => checked.advance(checked.commands.length, { ms });
const state = (checked: Checked, n: number) =>
  checked.at(n, (mark) => (mark as unknown as string[]).join(" "));

describe("Checked", () => {
  it("runs a changed text from the first change on", async () => {
    const { fake, documents } = start();
    expect(await all(documents.open("a", "one. two. three.", "[]"))).toEqual({ done: 3 });
    fake.ran = [];
    const changed = documents.open("a", "one. 2. three.", "[]");
    expect(await all(changed)).toEqual({ done: 3 });
    expect(fake.ran).toEqual(["2.", "three."]);
    expect(await state(changed, 1)).toBe("one.");
    expect(await state(changed, 3)).toBe("one. 2. three.");
  });

  it("runs all of it again with other files", async () => {
    const { fake, documents } = start();
    await all(documents.open("a", "one. two.", "[]"));
    fake.ran = [];
    await all(documents.open("a", "one. two.", '[["f","x"]]'));
    expect(fake.ran).toEqual(["one.", "two."]);
  });

  it("stops at a failure, and tries again what had less time", async () => {
    const { fake, documents } = start();
    const checked = documents.open("a", "one. slow. bad. two.", "[]");
    expect(await all(checked, 10)).toMatchObject({ done: 1, last: { kind: "time" } });
    expect(await all(checked, 10)).toMatchObject({ done: 1, last: { kind: "time" } });
    expect(fake.ran).toEqual(["one.", "slow."]);
    expect(await all(checked)).toMatchObject({ done: 2, last: { kind: "error" } });
    expect(fake.ran).toEqual(["one.", "slow.", "slow.", "bad."]);
  });

  it("gives a command the same time again when it is asked to", async () => {
    const { fake, documents } = start();
    const checked = documents.open("a", "slow.", "[]");
    await all(checked, 10);
    await checked.advance(1, { ms: 10, retry: true });
    expect(fake.ran).toEqual(["slow.", "slow."]);
  });

  it("makes the states again after the prover ended, also those of another document", async () => {
    const { fake, documents } = start();
    const first = documents.open("a", "one. two.", "[]");
    await all(first);
    const deep = documents.open("b", "three. deep. four.", "[]");
    expect(await all(deep)).toMatchObject({ done: 1, last: { kind: "stack" } });
    expect(fake.generation).toBe(2);
    expect(await state(first, 2)).toBe("one. two.");
    // The command that ended the prover is not run again.
    fake.ran = [];
    expect(await state(deep, 1)).toBe("three.");
    expect(await all(deep)).toMatchObject({ done: 1, last: { kind: "stack" } });
    expect(fake.ran).toEqual(["three."]);
  });

  it("ends between two commands when it is stopped", async () => {
    const { documents } = start();
    const checked = documents.open("a", "one. two. three.", "[]");
    let left = 2;
    expect(await checked.advance(3, { ms: 1000, stop: () => left-- === 0 })).toEqual({ done: 2 });
  });

  it("runs no further command for a request that was cancelled", async () => {
    const { fake, documents } = start();
    const checked = documents.open("a", "one. two. three.", "[]");
    const stop = new AbortController();
    // The first command tells the host what runs: Stop comes while it does.
    const ctx = { document: { firstLine: 0 }, signal: stop.signal, step: () => stop.abort() };
    expect(await checked.advance(3, stepping(ctx, checked, 1000))).toEqual({ done: 1 });
    expect(fake.ran).toEqual(["one."]);
  });
});
