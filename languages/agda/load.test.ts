import { afterEach, describe, expect, it, vi } from "vitest";
import { pack } from "../pack.ts";
import { type Agda, run } from "./load.ts";

const LIBRARY = pack([["Data/Nat.agdai", new Uint8Array(1)]]);

const seen = vi.hoisted(() => ({ std: [] as number[] }));
vi.mock("./engine.ts", () => ({
  runAgda: (_module: unknown, std: Map<string, unknown>) => {
    seen.std.push(std.size);
    return { responses: [], crash: undefined };
  },
}));

const agda = (): Agda => ({ module: {} as WebAssembly.Module, std: new Map() });
const make = () => [];

afterEach(() => {
  vi.unstubAllGlobals();
  seen.std.length = 0;
});

describe("run", () => {
  it("does not fetch the library for a text without an import from it", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    await run(agda(), "module A where\nopen import Agda.Builtin.Nat\n", make);
    expect(fetched).not.toHaveBeenCalled();
    expect(seen.std).toEqual([0]);
  });

  it("does not take an import in a comment for one", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    await run(
      agda(),
      "-- import Data.Nat\n{- {- a -} open import Data.Nat\n-}\nopen import Agda.Primitive\n",
      make,
    );
    expect(fetched).not.toHaveBeenCalled();
  });

  it("gives a text that imports from it the library, fetched once", async () => {
    const fetched = vi.fn(async () => ({ arrayBuffer: async () => LIBRARY.slice().buffer }));
    vi.stubGlobal("fetch", fetched);
    const a = agda();
    await run(a, "open import Data.Nat\n", make);
    await run(a, "open import Data.Nat\n", make);
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(seen.std).toEqual([1, 1]);
  });

  it("asks again after a download that failed", async () => {
    const fetched = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("stdlib.bin did not come"))
      .mockResolvedValue({ arrayBuffer: async () => LIBRARY.slice().buffer });
    vi.stubGlobal("fetch", fetched);
    const a = agda();
    await expect(run(a, "import Data.Nat\n", make)).rejects.toThrow("did not come");
    await run(a, "import Data.Nat\n", make);
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(seen.std).toEqual([1]);
  });
});
