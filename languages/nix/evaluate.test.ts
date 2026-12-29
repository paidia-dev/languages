import type { Item } from "@paidia/protocol";
import { expect, test, vi } from "vitest";
import type { Said } from "../command.ts";
import { needs } from "./derivations.ts";
import { type Engine, evaluate, type Input, parse } from "./evaluate.ts";

/** What the worker of an evaluation is made to do. */
let act: (follow: {
  said(all: Said[]): void;
  ended(status: number): void;
  failed(why: string): void;
  late(): void;
}) => void;
vi.mock("../command.ts", () => ({
  launchWithin: (_script: string, _job: object, _ms: number, follow: Parameters<typeof act>[0]) => {
    queueMicrotask(() => act(follow));
    return { end: () => {} };
  },
}));

const engine = { library: { path: "", files: {} } } as unknown as Engine;
const input: Input = { text: "1\n", firstLine: 0, files: [], stdin: "", argv: [] };

/** Every output at the end of a run in which the evaluator does `what`. */
async function shown(what: typeof act, of: "values" | "parsed" = "values") {
  act = what;
  const items: Record<string, Item[]> = {};
  const status = await new Promise((resolve) => {
    const sink = {
      emit: (part: string, all: Item[]) => {
        items[part] = [...(items[part] ?? []), ...all];
      },
      print: (part: string, stream: string, text: string) =>
        sink.emit(part, [{ kind: "text/x-ansi", data: { stream, text } }]),
      step: () => {},
      end: resolve,
    };
    if (of === "values") evaluate(engine, input)(sink);
    else parse(engine, input)(sink);
  });
  const texts = Object.entries(items).map(([part, all]) => [
    part,
    all
      .map(({ data }) => (typeof data === "string" ? data : (data as { text: string }).text))
      .join(""),
  ]);
  return { status, ...Object.fromEntries(texts) };
}

test("each output gets its own form of the value", async () => {
  expect(
    await shown((nix) => {
      nix.said([{ stream: "stdout", text: "1\n" }]);
      nix.said([{ event: { type: "json", text: "1" } }]);
      nix.said([{ event: { type: "derivations", error: "error: not a derivation" } }]);
      nix.ended(0);
    }),
  ).toEqual({ status: "ok", run: "1\n", json: "1", derivations: "error: not a derivation\n" });
});

test("derivations that need others are a graph too, with the outputs that are not just `out`", () => {
  const json = (drvs: object) =>
    JSON.stringify({ derivations: { "1x-a.drv": { inputs: { drvs } } } });
  expect(needs(json({}))).toEqual([]);
  const drvs = { "2y-b-1.0.drv": { outputs: ["out"] }, "3z-c.drv": { outputs: ["dev", "out"] } };
  expect(needs(json(drvs))[0]?.data).toEqual({
    layout: "layered",
    nodes: [
      { id: "1x-a.drv", label: "a" },
      { id: "2y-b-1.0.drv", label: "b-1.0" },
      { id: "3z-c.drv", label: "c" },
    ],
    edges: [
      { from: "1x-a.drv", to: "2y-b-1.0.drv" },
      { from: "1x-a.drv", to: "3z-c.drv", label: "dev, out" },
    ],
  });
});

test("an error is told in every output, in Nix's words", async () => {
  const all = await shown((nix) => {
    nix.said([{ stream: "stderr", text: "error: no\n" }]);
    nix.ended(1);
  });
  expect(all).toEqual({
    status: "error",
    run: "error: no\n",
    json: "error: no\n",
    derivations: "error: no\n",
  });
});

test("an evaluator that is stopped or breaks down says which", async () => {
  const late = await shown((nix) => nix.late());
  expect(late).toMatchObject({ status: "error", run: "Stopped after 60 seconds.\n" });
  const broken = await shown((nix) => nix.failed("something in it is nested too deeply"));
  expect(broken).toMatchObject({
    status: "error",
    json: "Nix broke down: something in it is nested too deeply.\n",
  });
});

test("an argument that evaluates nothing leaves the forms empty, and says so", async () => {
  const all = await shown((nix) => {
    nix.said([{ stream: "stdout", text: "(x + 1)\n" }]);
    nix.ended(0);
  });
  expect(all).toMatchObject({ status: "ok", json: "Nothing was evaluated.\n" });
});

test("a long text is cut after a whole line, and says how much is shown", async () => {
  const line = `${"x".repeat(99)}\n`;
  const all = await shown((nix) => {
    nix.said([{ event: { type: "json", text: line.repeat(10_000) } }]);
    nix.ended(0);
  });
  expect(all.json.endsWith("This is the start: 524,200 of 1,000,000 characters.\n")).toBe(true);
});

test("the parsed expression is code, and an error in it Nix's", async () => {
  const parsed = await shown((nix) => {
    nix.said([{ stream: "stdout", text: "(x: x)\n" }]);
    nix.ended(0);
  }, "parsed");
  expect(parsed).toEqual({ status: "ok", parsed: "(x: x)\n" });
  const wrong = await shown((nix) => {
    nix.said([{ stream: "stderr", text: "error: syntax error\n" }]);
    nix.ended(1);
  }, "parsed");
  expect(wrong).toEqual({ status: "error", parsed: "error: syntax error\n" });
});
