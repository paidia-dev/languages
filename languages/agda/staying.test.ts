import { afterEach, describe, expect, it, vi } from "vitest";
import { StayingAgda } from "./staying.ts";

/** Stand-ins for Agda: each answers a text at once, and has the memory it is told to have. */
const agdas = vi.hoisted(() => [] as { texts: string[]; bytes: number }[]);
vi.mock("./engine.ts", () => ({
  ENOUGH: Symbol("enough"),
  crashOf: () => undefined,
  Talk: class {
    run = { file: "Main.agda", module: "Main", responses: [] as unknown[], log: [] };
    first = () => "load";
    next() {
      this.run.responses.push({});
      return undefined;
    }
  },
  Process: class {
    texts: string[] = [];
    bytes = 200e6;
    polls: (waits: boolean) => Promise<void>;
    constructor(_module: unknown, _std: unknown, polls: (waits: boolean) => Promise<void>) {
      this.polls = polls;
      agdas.push(this);
    }
    get memory() {
      return { buffer: { byteLength: this.bytes } };
    }
    async begin() {
      for (;;) await this.polls(true);
    }
    text(_talk: unknown, text: string) {
      this.texts.push(text);
    }
    take = () => [];
    give() {}
  },
}));

afterEach(() => {
  agdas.length = 0;
});

const LIBRARY = new Map(["Nat", "No"].map((name) => [`src/Data/${name}.agda`, new Uint8Array()]));
const text = (n: number) => `module A.B where\nopen import Data.Nat -- import Data.No\nx = ${n}\n`;
const READS = "module A.B where\nimport Data.Nat\n";

describe("StayingAgda", () => {
  it("makes way for a new Agda that has read the imports, once its memory is large", async () => {
    const agda = new StayingAgda({} as WebAssembly.Module, LIBRARY, 1000, true);
    await agda.check(text(1), () => []);
    (agdas[0] as { bytes: number }).bytes = 500e6;
    await agda.check(text(2), () => []);
    await agda.check(text(3), () => []);
    expect(agdas.map(({ texts }) => texts)).toEqual([
      [READS, text(1), text(2)],
      [READS, text(3)],
    ]);
  });

  it("reads nothing ahead in the new Agda if a text waits already", async () => {
    const agda = new StayingAgda({} as WebAssembly.Module, LIBRARY, 1000, true);
    await agda.check(text(1), () => []);
    (agdas[0] as { bytes: number }).bytes = 500e6;
    await Promise.all([text(2), "x = 3\n", "x = 4\n"].map((t) => agda.check(t, () => [])));
    expect(agdas[1]?.texts).toEqual(["x = 3\n", "x = 4\n"]);
  });

  it("loads a run's text at once, with no load before it", async () => {
    const agda = new StayingAgda({} as WebAssembly.Module, LIBRARY, 1000, false);
    await agda.check(text(1), () => []);
    expect(agdas[0]?.texts).toEqual([text(1)]);
  });
});
