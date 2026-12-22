import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { type Job, launch, launchWithin, type Said } from "./command.ts";

const world = globalThis as { playground?: unknown };

beforeAll(() => {
  // What the conformance kit gives a worker in place of a browser's `Worker`.
  world.playground = {
    node: { getBuiltinModule: (name: string) => process.getBuiltinModule(name) },
  };
});
afterAll(() => {
  delete world.playground;
});

const job = {
  // The smallest module.
  module: new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])),
  argv: ["-x"],
  files: {},
  stdin: "",
} satisfies Job;

/** What a script says until it ends, as text. */
const heard = (script: string) =>
  new Promise<string[]>((resolve) => {
    const all: string[] = [];
    const add = (what: string) => void all.push(what);
    launch(script, job, {
      said: (said: Said[]) => add(JSON.stringify(said)),
      ended: (status) => {
        add(`ended ${status}`);
        resolve(all);
      },
      failed: (why) => {
        add(`failed ${why}`);
        resolve(all);
      },
    });
  });

describe("a program in a worker of its own", () => {
  test("gets its job; what it says arrives in order, then its status", async () => {
    expect(
      await heard(`onmessage = ({ data }) => {
        postMessage({ said: [{ stream: "stdout", text: data.argv[0] }] });
        postMessage({ status: 3 });
        postMessage({ said: [{ event: "late" }] });
      };`),
    ).toEqual(['[{"stream":"stdout","text":"-x"}]', "ended 3"]);
  });

  test("an error of the script is told once", async () => {
    expect(await heard('onmessage = () => { throw new Error("no"); };')).toEqual(["failed no"]);
  });

  test("one that does not end is ended when its time is over", async () => {
    const said: string[] = [];
    await new Promise<void>((resolve) => {
      launchWithin(
        "onmessage = () => { postMessage({ said: [{ event: 1 }] }); for (;;); };",
        job,
        300,
        {
          said: () => void said.push("said"),
          alive: () => {},
          ended: () => void said.push("ended"),
          failed: () => void said.push("failed"),
          late: () => {
            said.push("late");
            resolve();
          },
        },
      );
    });
    expect(said.at(-1)).toBe("late");
    expect(said).not.toContain("ended");
  });

  test("the host hears now and then that it runs, until it ends", () => {
    vi.useFakeTimers();
    try {
      let alive = 0;
      const run = launchWithin("onmessage = () => { for (;;); };", job, 0, {
        said: () => {},
        alive: () => void alive++,
        ended: () => {},
        failed: () => {},
        late: () => {},
      });
      // The host ends an output that says nothing for a minute.
      vi.advanceTimersByTime(60_000);
      expect(alive).toBeGreaterThan(5);
      run.end();
      const heard = alive;
      vi.advanceTimersByTime(60_000);
      expect(alive).toBe(heard);
    } finally {
      vi.useRealTimers();
    }
  });
});
