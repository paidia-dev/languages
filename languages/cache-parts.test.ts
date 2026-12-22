import { expect, test } from "vitest";
import { type Inputs, lines } from "./cache-parts.ts";

/** Each derivation with what it is built from, `name' or `name^output'. */
const graph: Record<string, string[]> = {
  packages: ["lua", "koka", "frame"],
  frame: ["bash"],
  koka: ["koka-compiler"],
  "koka-compiler": ["ghc", "bash"],
  ghc: [],
  bash: [],
  lua: ["lua-wasm", "lua-workers", "bash"],
  "lua-wasm": ["emscripten"],
  "lua-workers": ["node"],
  emscripten: [],
  node: [],
  // Two sites: `packer' is in neither package without libraries, `inspect' in one site.
  "lua-ada": ["lua-wasm", "lua-workers^out", "lua-workers^lock", "libraries-ada", "bash"],
  "libraries-ada": ["packer", "inspect", "lua-wasm"],
  inspect: ["luarocks", "bash"],
  luarocks: ["gcc"],
  gcc: [],
  "lua-bob": ["lua-wasm", "lua-workers", "libraries-bob", "bash"],
  "libraries-bob": ["packer", "greeting", "lua-wasm"],
  greeting: [],
  packer: ["rustc", "node"],
  rustc: [],
};
const read = (name: string): Inputs => {
  const inputs = new Map<string, string[]>();
  for (const input of graph[name] ?? []) {
    const [from = "", output = "out"] = input.split("^");
    inputs.set(from, [...(inputs.get(from) ?? []), output]);
  }
  return inputs;
};

test("the packages, and what a site's own derivations take that is not its own", () => {
  expect(
    Object.fromEntries(lines(read, "packages", { lua: ["lua-ada", "lua-bob"] })),
  ).toStrictEqual({
    "lua^out": ["packages"],
    "koka^out": ["packages"],
    "frame^out": ["packages"],
    // Not what they are built from (emscripten, rustc), nor what is one site's (inspect, luarocks).
    "lua-wasm^out": ["lua"],
    "lua-workers^out": ["lua"],
    "lua-workers^lock": ["lua"],
    "packer^out": ["lua"],
    "bash^out": ["lua"],
  });
});

test("a language needs two sites that differ from the package without libraries", () => {
  for (const sites of [["lua-ada"], ["lua-ada", "lua-ada"], ["lua-ada", "lua"]])
    expect(() => lines(read, "packages", { lua: sites })).toThrow(
      "lua: `sites' of its checks needs two packages",
    );
});

test("a package of the flake that one site alone has is no site's own", () => {
  const sites = { lua: ["lua-ada", "lua-bob"] };
  expect(lines(read, "packages", sites, ["packer", "lua-wasm"]).size).toBe(8);
  expect(() => lines(read, "packages", sites, ["packer", "luarocks"])).toThrow(
    "lua: only one of its `sites' is built from luarocks",
  );
});
