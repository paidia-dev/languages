import { ErrorCodes } from "@paidia/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adapt } from "./adapter.ts";
import { OUTPUTS } from "./outputs.ts";

type Json = Record<string, unknown>;

const uri = "playground:///rocq/main.v";
const file = "file:///work/main.v";
const at = { line: 0, character: 0 };

/** The adapter between a host that shows what is being checked and a coq-lsp the test plays. */
function harness() {
  const toHost: Json[] = [];
  const toServer: Json[] = [];
  let fromHost: (m: string) => void = () => {};
  let fromServer: (m: unknown) => void = () => {};
  adapt({
    host: {
      post: (m) => toHost.push(JSON.parse(m) as Json),
      listen: (h) => {
        fromHost = h;
      },
    },
    server: {
      post: (m) => toServer.push(JSON.parse(m) as Json),
      listen: (h) => {
        fromServer = h;
      },
    },
    root: "file:///work/",
    outputs: OUTPUTS,
  });
  const host = (m: Json) => fromHost(JSON.stringify({ jsonrpc: "2.0", ...m }));
  const server = (m: Json) => fromServer({ jsonrpc: "2.0", ...m });
  host({
    id: 1,
    method: "initialize",
    params: { capabilities: { experimental: { playground: { features: ["checking"] } } } },
  });
  const open = (text: string) =>
    host({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "rocq", version: 1, text } },
    });
  const publish = (...diagnostics: Json[]) =>
    server({
      method: "textDocument/publishDiagnostics",
      params: { uri: file, version: 1, diagnostics },
    });
  /** The document is checked to line `lines[0]`, or to its end. */
  const progress = (...lines: number[]) =>
    server({
      method: "$/coq/fileProgress",
      params: {
        textDocument: { uri: file, version: 1 },
        processing: lines.map((line) => ({
          range: { start: { line, character: 0 }, end: { line: 99, character: 0 } },
        })),
      },
    });
  /** What the server was told of when to say diagnostics. */
  const eager = () =>
    toServer
      .filter((m) => m["method"] === "workspace/didChangeConfiguration")
      .map((m) => (m["params"] as { settings: Json }).settings["eager_diagnostics"]);
  /** What the host was sent of `method`. */
  const heard = (method: string) =>
    toHost.filter((m) => m["method"] === method).map((m) => m["params"] as Json);
  /** Answers the last request the adapter made of the server. */
  const answer = async (reply: Json) => {
    const asked = toServer.findLast((m) => typeof m["id"] === "number" && (m["id"] as number) < 0);
    server({ id: asked?.["id"], ...reply });
    await vi.advanceTimersByTimeAsync(0);
    return asked?.["method"];
  };
  return { toHost, toServer, host, server, open, publish, progress, eager, heard, answer };
}

const said = (message: string, severity = 3): Json => ({
  range: { start: at, end: at },
  severity,
  message,
});

describe("the adapter", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("rewrites the URIs of documents both ways, and no other text", () => {
    const t = harness();
    t.open(`${uri} is no document here`);
    expect(t.toServer.at(-1)?.["params"]).toEqual({
      textDocument: {
        uri: file,
        languageId: "rocq",
        version: 1,
        text: `${uri} is no document here`,
      },
    });
    t.publish(said("file:///x"));
    expect(t.heard("textDocument/publishDiagnostics")).toEqual([
      { uri, version: 1, diagnostics: [said("file:///x")] },
    ]);
    t.server({ id: 5, result: [{ uri: file }, { targetUri: "file:///nix/store/x/Nat.v" }] });
    expect(t.toHost.at(-1)?.["result"]).toEqual([{ uri }, { targetUri: "playground://outside/" }]);
  });

  it("leaves out what coq-lsp says of its plugins, but no error", () => {
    const t = harness();
    t.open("");
    const failed = said("Serlib plugin: x failed", 1);
    t.publish(said("Serlib plugin: x is not known", 2), said("[Loading ML file x]"), failed);
    expect(t.heard("textDocument/publishDiagnostics")[0]?.["diagnostics"]).toEqual([failed]);
  });

  it("sends a few of many diagnostics, and the last before nothing is left to check", () => {
    const t = harness();
    t.open("");
    for (let i = 0; i < 100; i++) {
      t.publish(said(`message ${i}`));
      t.progress(i);
      vi.advanceTimersByTime(10);
    }
    t.progress();
    const diagnostics = t.heard("textDocument/publishDiagnostics");
    expect(diagnostics.length).toBeLessThan(5);
    expect(diagnostics.at(-1)?.["diagnostics"]).toEqual([said("message 99")]);
    const checking = t.heard("playground/checking");
    expect(checking.length).toBeLessThan(13);
    expect(checking.at(-1)?.["ranges"]).toEqual([]);
    expect(t.toHost.at(-1)?.["method"]).toBe("playground/checking");
    vi.advanceTimersByTime(1000);
    expect(t.heard("textDocument/publishDiagnostics")).toHaveLength(diagnostics.length);
  });

  it("bounds the diagnostics it sends and the messages of a run", async () => {
    const t = harness();
    t.open("Search _.");
    t.publish(...Array.from({ length: 50_000 }, (_, i) => said(`lemma_${i} : nat`.padEnd(100))));
    expect(JSON.stringify(t.toHost.at(-1)).length).toBeLessThan(300_000);
    expect(t.eager()).toEqual([false]);
    t.host({
      id: 2,
      method: "playground/produce",
      params: { output: "run", textDocument: { uri } },
    });
    await t.answer({ result: { spans: [], completed: { status: ["Yes"] } } });
    const run = t.toHost.at(-1)?.["result"] as { status: string; items: { data: string }[] };
    expect(run.status).toBe("ok");
    expect(JSON.stringify(run).length).toBeLessThan(1_000_000);
    expect(run.items.at(-1)?.data).toMatch(/^\[\d+ more messages of this command not shown\]\n$/);
    t.publish(said("shorter"));
    expect(t.eager()).toEqual([false, true]);
  });

  it("says that nothing is left to check once coq-lsp stays idle", () => {
    const t = harness();
    t.open("");
    const status = (status: string) =>
      t.server({ method: "$/coq/serverStatus", params: { status } });
    status("Busy");
    t.progress(0);
    for (const s of ["Idle", "Busy"]) {
      status(s);
      vi.advanceTimersByTime(90);
    }
    expect(t.heard("playground/checking")).toHaveLength(1);
    status("Idle");
    vi.advanceTimersByTime(100);
    expect(t.heard("playground/checking").at(-1)?.["ranges"]).toEqual([]);
  });

  it.each([
    ["a run", "playground/produce", { output: "run" }, "coq/getDocument"],
    [
      "goals",
      "playground/produce",
      { output: "goals", range: { start: at, end: at } },
      "proof/goals",
    ],
    ["a step", "playground/step", { to: "next" }, "coq/getDocument"],
    [
      "a name's detail",
      "playground/inspect",
      { output: "goals", item: "goals@0:0", tag: "0.0:x" },
      "proof/goals",
    ],
    ["hover", "textDocument/hover", { position: at }, "proof/goals"],
  ])("answers %s whose document changed meanwhile as such", async (_, method, params, asked) => {
    const t = harness();
    t.open("Check nat.");
    t.publish(said("nat : Set"));
    t.host({ id: 2, method, params: { textDocument: { uri }, ...params } });
    const error = { code: -32802, message: "Request got old in server" };
    expect(await t.answer({ error })).toBe(asked);
    expect(t.toHost.at(-1)).toEqual({
      jsonrpc: "2.0",
      id: 2,
      error: { code: ErrorCodes.ContentModified, message: "the document changed" },
    });
  });

  it("gives a name's detail where coq-lsp cannot say its definition", async () => {
    const t = harness();
    t.open("Check nat.");
    t.host({
      id: 2,
      method: "playground/inspect",
      params: { textDocument: { uri }, output: "goals", item: "goals@0:10", tag: "0.0:nat" },
    });
    expect(await t.answer({ result: {} })).toBe("proof/goals");
    const end = { line: 0, character: 10 };
    expect(await t.answer({ result: { spans: [{ range: { start: at, end } }] } })).toBe(
      "coq/getDocument",
    );
    const line = { line: 1, character: 0 };
    t.server({
      method: "textDocument/publishDiagnostics",
      params: {
        uri: "file:///work/run1.v",
        version: 1,
        diagnostics: [{ range: { start: line, end: line }, severity: 3, message: "nat : Set" }],
      },
    });
    expect(await t.answer({ result: { spans: [] } })).toBe("coq/getDocument");
    const error = { code: -32803, message: "Cannot open file: Datatypes.glob" };
    expect(await t.answer({ error })).toBe("textDocument/definition");
    expect(t.toHost.at(-1)?.["result"]).toEqual({ contents: "```\nnat : Set\n```" });
  });

  it("answers with an error of coq-lsp's as it is", async () => {
    const t = harness();
    t.open("");
    t.host({
      id: 2,
      method: "playground/produce",
      params: { output: "run", textDocument: { uri } },
    });
    await t.answer({ error: { code: -32603, message: "The language server answered too much" } });
    expect(t.toHost.at(-1)?.["error"]).toEqual({
      code: -32603,
      message: "The language server answered too much",
    });
  });
});
