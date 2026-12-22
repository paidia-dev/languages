import { beforeEach, expect, it, vi } from "vitest";
import { Compiler, Stopped } from "./compiler.ts";
import type { Files, Options, Runtime } from "./runtime.ts";

/** What the compiler does with a text, in a stand-in for its runtime. */
let answer: (text: string, options: Options) => unknown;
let memory = 0;
let started = 0;
let stopped = 0;
beforeEach(() => {
  memory = started = stopped = 0;
});

vi.mock("./runtime.ts", () => ({
  startRuntime: async (_: Files, options: Options): Promise<Runtime> => {
    started++;
    let dead = false;
    const fell = (error: unknown) => {
      dead = true;
      options.fell(error);
    };
    const Server = {
      Reference: () => undefined,
      Compile: async (text: string) => {
        try {
          return JSON.stringify(await answer(text, { ...options, fell }));
        } catch (error) {
          dead = !(error instanceof SyntaxError);
          throw error;
        }
      },
      Image: () => {
        if (dead) throw new Error("the runtime has ended");
        return new Uint8Array(1);
      },
    };
    return {
      setModuleImports: () => undefined,
      getAssemblyExports: async () => ({ Playground: { Server } }),
      memory: () => memory,
      stop: () => stopped++,
    };
  },
}));

const compiler = () =>
  new Compiler({
    native: {} as WebAssembly.Module,
    files: new Map(),
    references: new Map([["a.dll", new Uint8Array()]]),
  });

it("answers one call at a time, in order", async () => {
  const log: string[] = [];
  answer = async (text) => {
    log.push(`${text} begins`);
    await new Promise((later) => setTimeout(later));
    log.push(`${text} ends`);
    return text;
  };
  const one = compiler();
  expect(await Promise.all([one.ask("Compile", "a"), one.ask("Compile", "b")])).toEqual(["a", "b"]);
  expect(log).toEqual(["a begins", "a ends", "b begins", "b ends"]);
  expect([started, stopped]).toEqual([1, 0]);
});

it("starts anew after a text that ended it, and says why it did", async () => {
  answer = (text, { stderr, fell }) => {
    if (text === "fine") return text;
    if (text === "wrong") throw new SyntaxError("an exception of .NET's");
    for (const byte of new TextEncoder().encode("System.StackOverflowException")) stderr?.(byte);
    if (text === "deep") throw new WebAssembly.RuntimeError("unreachable");
    setTimeout(() => fell(new Error("exit")));
    return new Promise(() => undefined);
  };
  const one = compiler();
  await expect(one.ask("Compile", "wrong")).rejects.toThrow("an exception of .NET's");
  expect([started, stopped]).toEqual([1, 0]);
  for (const text of ["deep", "deep later"]) {
    const told = await one.ask("Compile", text).catch((error) => error);
    expect(told).toBeInstanceOf(Stopped);
    expect(String(told)).toMatch(/nested too deeply/);
  }
  expect(await one.ask("Compile", "fine")).toBe("fine");
  expect([started, stopped]).toEqual([3, 2]);
});

it("starts anew when its memory has grown", async () => {
  answer = (text) => text;
  const one = compiler();
  memory = 1.5 * 2 ** 30;
  await one.ask("Compile", "a");
  expect([started, stopped]).toEqual([1, 1]);
  memory = 0;
  expect(await one.ask("Compile", "b")).toBe("b");
  expect(started).toBe(2);
});
