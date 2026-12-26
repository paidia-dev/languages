import { afterEach, expect, test, vi } from "vitest";
import { loadExecute } from "./execute.ts";

afterEach(() => vi.unstubAllGlobals());

const program = { units: [], problems: [], place: () => null };
const given = {
  argv: [],
  input: "",
  out: { print: () => {}, table: () => {} },
  signal: new AbortController().signal,
};

/** What a run answers whose worker is one of `Worker`, in the browser's terms. */
async function answer(Worker: unknown) {
  vi.stubGlobal("fetch", async () => new Response(""));
  vi.stubGlobal("Worker", Worker);
  const execute = await loadExecute();
  // The worker of the first run is made before it, and may have failed by now.
  await new Promise((resolve) => setTimeout(resolve));
  return (await execute(program, given)).error?.message;
}

test("a worker that the browser does not start is an answer in words", async () => {
  class Dead {
    onerror?: (event: { message: string; preventDefault(): void }) => void;
    message = "";
    constructor() {
      queueMicrotask(() => this.onerror?.({ message: this.message, preventDefault() {} }));
    }
    postMessage() {}
    terminate() {}
  }
  expect(await answer(Dead)).toBe("The browser started no worker for the program");
  class Broken extends Dead {
    override message = "out of memory";
  }
  expect(await answer(Broken)).toBe("The program's worker failed: out of memory");
  class Refused {
    constructor() {
      throw new DOMException("refused", "SecurityError");
    }
  }
  expect(await answer(Refused)).toBe("The browser started no worker for the program");
});
