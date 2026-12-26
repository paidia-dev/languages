import { ErrorCodes } from "@paidia/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Library } from "../libraries.ts";
import { adapt, type Endpoint, explain, moduleName } from "./adapter.ts";

type Json = Record<string, unknown>;

/** Lean's answer once it has listed all of a document's diagnostics; none to anything else. */
const listed = (message: Json): Json | undefined =>
  message["method"] === "textDocument/waitForDiagnostics" ? { result: {} } : undefined;

/** The adapter between a fake host and a fake Lean: what each side was sent. */
function harness(lean: (message: Json) => Json | undefined = listed) {
  const toHost: Json[] = [];
  const toServer: Json[] = [];
  let fromHost: (m: string) => void = () => {};
  let fromServer: (m: string) => void = () => {};
  const host: Endpoint = {
    post: (m) => toHost.push(JSON.parse(m) as Json),
    listen: (h) => {
      fromHost = h;
    },
  };
  const server: Endpoint = {
    post: (m) => {
      const message = JSON.parse(m) as Json;
      toServer.push(message);
      const reply = lean(message);
      if (reply)
        queueMicrotask(() =>
          fromServer(JSON.stringify({ jsonrpc: "2.0", id: message["id"], ...reply })),
        );
    },
    listen: (h) => {
      fromServer = h;
    },
  };
  adapt({
    host,
    server,
    root: "file:///work/",
    program: async () => undefined,
    judge: async () => undefined,
  });
  return {
    toHost,
    toServer,
    host: (m: Json) => fromHost(JSON.stringify({ jsonrpc: "2.0", ...m })),
    server: (m: Json) => fromServer(JSON.stringify({ jsonrpc: "2.0", ...m })),
  };
}

const uri = "playground:///lean/main.lean";

describe("the adapter", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("names a document for Lean in its root, a module name each", () => {
    expect(moduleName(uri)).toBe("main");
    expect(moduleName("playground:///lean/2-a b.lean")).toBe("M2_a_b");
  });

  it("adds the playground capability and asks for whole documents", () => {
    const t = harness();
    t.host({ id: 1, method: "initialize", params: { processId: 7, capabilities: {} } });
    expect(t.toServer[0]?.["params"]).toMatchObject({ processId: null, rootUri: null });
    t.server({
      id: 1,
      result: {
        capabilities: {
          textDocumentSync: { change: 2, openClose: true },
          experimental: { rpcProvider: {} },
        },
      },
    });
    const capabilities = ((t.toHost[0] as Json)["result"] as { capabilities: Json }).capabilities;
    expect(capabilities["textDocumentSync"]).toEqual({ change: 1, openClose: true });
    expect(capabilities["experimental"]).toMatchObject({
      rpcProvider: {},
      playground: { version: 1, features: ["inspect"] },
    });
  });

  it("rewrites the URIs of documents both ways; a place outside them is one name", () => {
    const t = harness();
    t.host({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "lean", version: 1, text: "" } },
    });
    expect(t.toServer[0]?.["params"]).toEqual({
      textDocument: { uri: "file:///work/main.lean", languageId: "lean4", version: 1, text: "" },
    });
    t.host({
      id: 2,
      method: "textDocument/definition",
      params: { textDocument: { uri }, position: { line: 0, character: 0 } },
    });
    expect(
      ((t.toServer[1] as Json)["params"] as { textDocument: { uri: string } }).textDocument.uri,
    ).toBe("file:///work/main.lean");
    t.server({
      id: 2,
      result: [
        { targetUri: "file:///work/main.lean", text: "file:///work/main.lean" },
        { targetUri: "file:///nix/store/x-lean/Init/Prelude.lean" },
      ],
    });
    expect(t.toHost[0]?.["result"]).toEqual([
      { targetUri: uri, text: "file:///work/main.lean" },
      { targetUri: "playground://outside/" },
    ]);
  });

  it("keeps Lean's own requests and notifications from the host", () => {
    const t = harness();
    t.server({ id: "register_lean_watcher", method: "client/registerCapability", params: {} });
    expect(t.toServer).toEqual([{ jsonrpc: "2.0", id: "register_lean_watcher", result: null }]);
    t.server({ method: "$/lean/ileanInfoUpdate", params: {} });
    expect(t.toHost).toEqual([]);
  });

  it("tells a host that named `checking` what Lean still checks of its documents", async () => {
    const t = harness();
    t.host({
      id: 1,
      method: "initialize",
      params: { capabilities: { experimental: { playground: { features: ["checking"] } } } },
    });
    t.host({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "lean", version: 3, text: "" } },
    });
    const range = { start: { line: 0, character: 0 }, end: { line: 1, character: 0 } };
    const progress = (processing: unknown[]) =>
      t.server({
        method: "$/lean/fileProgress",
        params: { textDocument: { uri: "file:///work/main.lean", version: 3 }, processing },
      });
    progress([{ range, kind: 1 }]);
    progress([{ range, kind: 1 }]);
    progress([]);
    await Promise.resolve();
    const sent = t.toHost
      .filter((m) => m["method"] === "playground/checking")
      .map((m) => m["params"]);
    expect(sent).toEqual([
      { textDocument: { uri, version: 3 }, ranges: [range] },
      { textDocument: { uri, version: 3 }, ranges: [] },
    ]);
  });

  it("holds an empty list until Lean finished checking its version, for a host without checking", async () => {
    const t = harness();
    t.host({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "lean", version: 1, text: "" } },
    });
    const lean = "file:///work/main.lean";
    const publish = (version: number) =>
      t.server({
        method: "textDocument/publishDiagnostics",
        params: { uri: lean, version, diagnostics: [] },
      });
    const finished = (version: number) =>
      t.server({
        method: "$/lean/fileProgress",
        params: { textDocument: { uri: lean, version }, processing: [] },
      });
    const published = () =>
      t.toHost
        .filter((m) => m["method"] === "textDocument/publishDiagnostics")
        .map((m) => (m["params"] as Json)["version"]);
    publish(1);
    publish(2);
    finished(1);
    await Promise.resolve();
    expect(published()).toEqual([]);
    finished(2);
    await Promise.resolve();
    expect(published()).toEqual([2]);
    publish(2);
    expect(published()).toEqual([2, 2]);
  });

  it("sends an empty list at once to a host that named checking", () => {
    const t = harness();
    t.host({
      id: 1,
      method: "initialize",
      params: { capabilities: { experimental: { playground: { features: ["checking"] } } } },
    });
    t.host({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "lean", version: 1, text: "" } },
    });
    t.server({
      method: "textDocument/publishDiagnostics",
      params: { uri: "file:///work/main.lean", version: 1, diagnostics: [] },
    });
    expect(t.toHost.filter((m) => m["method"] === "textDocument/publishDiagnostics")).toEqual([
      {
        jsonrpc: "2.0",
        method: "textDocument/publishDiagnostics",
        params: { uri, version: 1, diagnostics: [] },
      },
    ]);
  });

  it("sends a few of many lists, and the last before nothing is left to check", () => {
    vi.useFakeTimers();
    const t = harness();
    t.host({
      id: 1,
      method: "initialize",
      params: { capabilities: { experimental: { playground: { features: ["checking"] } } } },
    });
    t.host({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "lean", version: 1, text: "" } },
    });
    const lean = "file:///work/main.lean";
    const progress = (processing: unknown[]) =>
      t.server({
        method: "$/lean/fileProgress",
        params: { textDocument: { uri: lean, version: 1 }, processing },
      });
    const said = (line: number) => {
      const range = { start: { line, character: 0 }, end: { line, character: 5 } };
      return { range, severity: 3, message: "x".repeat(1000) };
    };
    progress([{ range: said(0).range, kind: 1 }]);
    for (let i = 1; i <= 400; i++) {
      t.server({
        method: "textDocument/publishDiagnostics",
        params: {
          uri: lean,
          version: 1,
          diagnostics: Array.from({ length: i }, (_, n) => said(n)),
        },
      });
      vi.advanceTimersByTime(5);
    }
    progress([]);
    const lists = t.toHost
      .filter((m) => m["method"] === "textDocument/publishDiagnostics")
      .map((m) => (m["params"] as { diagnostics: Json[] }).diagnostics);
    expect(lists.length).toBeLessThan(8);
    expect(JSON.stringify(lists.at(-1)).length).toBeLessThan(300_000);
    // The last one is of the whole document: what of it is left out is counted at its end.
    expect(lists.at(-1)?.at(-1)?.["range"]).toEqual(said(399).range);
    expect(t.toHost.at(-1)?.["params"]).toMatchObject({ ranges: [] });
    vi.advanceTimersByTime(1000);
    expect(t.toHost.at(-1)?.["method"]).toBe("playground/checking");
  });

  it("sends a list that comes after the end of the check at once", async () => {
    vi.useFakeTimers();
    const t = harness();
    t.host({
      id: 1,
      method: "initialize",
      params: { capabilities: { experimental: { playground: { features: ["checking"] } } } },
    });
    t.host({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "lean", version: 1, text: "" } },
    });
    const lean = "file:///work/main.lean";
    const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } };
    const publish = (diagnostics: unknown[]) =>
      t.server({
        method: "textDocument/publishDiagnostics",
        params: { uri: lean, version: 1, diagnostics },
      });
    publish([]);
    t.server({
      method: "$/lean/fileProgress",
      params: { textDocument: { uri: lean, version: 1 }, processing: [] },
    });
    await Promise.resolve();
    publish([{ range, message: "bad" }]);
    const lists = t.toHost
      .filter((m) => m["method"] === "textDocument/publishDiagnostics")
      .map((m) => (m["params"] as { diagnostics: Json[] }).diagnostics.length);
    expect(lists).toEqual([0, 1]);
  });

  it("says a check is over once its last list is there: of a failed import Lean says it before", async () => {
    for (const features of [["checking"], []]) {
      const t = harness();
      t.host({
        id: 1,
        method: "initialize",
        params: { capabilities: { experimental: { playground: { features } } } },
      });
      t.host({
        method: "textDocument/didOpen",
        params: { textDocument: { uri, languageId: "lean", version: 1, text: "import Clo" } },
      });
      const lean = "file:///work/main.lean";
      const range = { start: { line: 0, character: 0 }, end: { line: 1, character: 0 } };
      const progress = (processing: unknown[]) =>
        t.server({
          method: "$/lean/fileProgress",
          params: { textDocument: { uri: lean, version: 1 }, processing },
        });
      const publish = (diagnostics: unknown[]) =>
        t.server({
          method: "textDocument/publishDiagnostics",
          params: { uri: lean, version: 1, diagnostics },
        });
      // What Lean 4.37 sends, in its order.
      progress([{ range, kind: 1 }]);
      publish([]);
      progress([]);
      progress([{ range, kind: 2 }]);
      publish([{ range, message: "unknown module" }]);
      await new Promise((resolve) => setTimeout(resolve));
      const heard = t.toHost
        .filter((m) => typeof m["method"] === "string")
        .map((m) => {
          const said = m["params"] as { diagnostics?: unknown[]; ranges?: unknown[] };
          return said.diagnostics
            ? `${said.diagnostics.length} listed`
            : `${said.ranges?.length} left`;
        });
      expect(heard).toEqual(
        features.length > 0 ? ["1 left", "0 listed", "1 listed", "0 left"] : ["1 listed"],
      );
      expect(
        t.toServer.filter((m) => m["method"] === "textDocument/waitForDiagnostics"),
      ).toHaveLength(1);
    }
  });

  it("gives a host without the goals kind Lean's plain goals", async () => {
    const t = harness((m) => {
      if (m["method"] === "$/lean/plainGoal")
        return { result: { goals: ["n : Nat\n⊢ 0 + n = n"] } };
      if (m["method"] === "$/lean/plainTermGoal") return { result: null };
      return undefined;
    });
    t.host({ id: 1, method: "initialize", params: { capabilities: {} } });
    t.host({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "lean", version: 1, text: "" } },
    });
    const start = { line: 0, character: 0 };
    t.host({
      id: 2,
      method: "playground/produce",
      params: { output: "goals", textDocument: { uri }, range: { start, end: start } },
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(t.toHost.find((m) => m["id"] === 2)?.["result"]).toMatchObject({
      status: "ok",
      items: [{ kind: "text/plain", data: "n : Nat\n⊢ 0 + n = n\n" }],
    });
  });

  it.each([
    ["an edit", ErrorCodes.ContentModified],
    ["closing", ErrorCodes.ContentModified],
    ["a cancel", ErrorCodes.RequestCancelled],
  ])("ends a run at %s, never with the new text's output", async (what, code) => {
    const lean = "file:///work/main.lean";
    const settle = () => new Promise((r) => setTimeout(r, 0));
    for (const text of [undefined, "#eval 2"]) {
      const hidden = text !== undefined;
      const about = (m: Json) => ((m["params"] as Json)["uri"] as string) ?? "";
      // A text that is not the document's is a hidden copy, which waits.
      const t = harness((m) =>
        m["method"] === "textDocument/waitForDiagnostics" && hidden && about(m) === lean
          ? { result: {} }
          : undefined,
      );
      const document = { uri, languageId: "lean", version: 1, text: "#eval 1" };
      t.host({ method: "textDocument/didOpen", params: { textDocument: document } });
      const publish = (version: number, message: string) => {
        const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } };
        const diagnostics = [{ range, severity: 3, message }];
        const params = { uri: lean, version, diagnostics };
        t.server({ method: "textDocument/publishDiagnostics", params });
      };
      if (hidden) publish(1, "1");
      const run = { output: "run", textDocument: { uri, text }, trigger: "run" };
      t.host({ id: 7, method: "playground/produce", params: run });
      await settle();
      const asked = t.toServer.findLast((m) => m["method"] === "textDocument/waitForDiagnostics");
      expect(about(asked as Json) === lean).toBe(!hidden);
      if (what === "an edit")
        t.host({
          method: "textDocument/didChange",
          params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: "#eval 5" }] },
        });
      else if (what === "closing")
        t.host({ method: "textDocument/didClose", params: { textDocument: { uri } } });
      else t.host({ method: "$/cancelRequest", params: { id: 7 } });
      publish(2, "5");
      t.server({ id: asked?.["id"], result: {} });
      await settle();
      const answers = t.toHost.filter((m) => m["id"] !== undefined);
      expect(answers).toMatchObject([{ id: 7, error: { code } }]);
      const closed = t.toServer.filter((m) => m["method"] === "textDocument/didClose");
      expect(closed).toHaveLength(Number(hidden) + Number(what === "closing"));
    }
  });

  it("answers a tag it did not make with nothing", async () => {
    const t = harness();
    t.host({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "lean", version: 1, text: "" } },
    });
    t.host({
      id: 5,
      method: "playground/inspect",
      params: { output: "goals", textDocument: { uri }, item: "nope", tag: "0.0" },
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(t.toHost).toEqual([{ jsonrpc: "2.0", id: 5, result: { contents: "" } }]);
  });

  it("keeps one RPC session per document, the references with their item, and releases them", async () => {
    let sessions = 0;
    let restarted = false;
    const goal = {
      hyps: [],
      type: { tag: [{ info: { p: "9" }, subexprPos: "/" }, { text: "True" }] },
      ctx: { p: "8" },
    };
    const t = harness((m) => {
      const params = m["params"] as Json;
      if (m["method"] === "$/lean/rpc/connect") return { result: { sessionId: `s${++sessions}` } };
      if (m["method"] !== "$/lean/rpc/call") return undefined;
      if (restarted && params["sessionId"] === "s1") {
        restarted = false;
        return { error: { code: -32900, message: "Outdated RPC session" } };
      }
      if (params["method"] === "Lean.Widget.getInteractiveGoals")
        return { result: { goals: [goal] } };
      if (params["method"] === "Lean.Widget.getInteractiveTermGoal") return { result: null };
      if (params["method"] === "Lean.Widget.InteractiveDiagnostics.infoToInteractive")
        return { result: { type: { text: "Prop" }, exprExplicit: { text: "True" } } };
      return { result: [] };
    });
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const kinds = ["application/vnd.playground.goals+json"];
    t.host({
      id: 1,
      method: "initialize",
      params: { capabilities: { experimental: { playground: { kinds } } } },
    });
    t.host({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "lean", version: 1, text: "" } },
    });
    const produce = (id: number) =>
      t.host({
        id,
        method: "playground/produce",
        params: {
          output: "goals",
          textDocument: { uri },
          range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
        },
      });
    produce(2);
    await settle();
    produce(3);
    await settle();
    const replies = t.toHost.filter((m) => m["id"] === 2 || m["id"] === 3);
    const refs = replies.map((m) => (m["result"] as { items: { ref?: string }[] }).items[0]?.ref);
    expect(refs).toEqual(["lean:1", "lean:2"]);
    const sent = (method: string) => t.toServer.filter((m) => m["method"] === method);
    expect(sent("$/lean/rpc/connect")).toHaveLength(1);

    t.host({
      id: 4,
      method: "playground/inspect",
      params: { output: "goals", textDocument: { uri }, item: "goals@0:0", tag: "0.0" },
    });
    await settle();
    expect(t.toHost.find((m) => m["id"] === 4)?.["result"]).toEqual({
      contents: "```lean\nTrue : Prop\n```",
    });
    const asked = sent("$/lean/rpc/call").map((m) => (m["params"] as Json)["method"]);
    expect(asked.filter((n) => n === "Lean.Widget.getInteractiveGoals")).toHaveLength(2);

    t.host({ method: "playground/release", params: { refs: ["lean:1"] } });
    expect(sent("$/lean/rpc/release").map((m) => m["params"])).toEqual([
      { uri: "file:///work/main.lean", sessionId: "s1", refs: [{ p: "9" }, { p: "8" }] },
    ]);

    // A restarted file worker: Lean asks to connect again, and the goals come from the new session.
    restarted = true;
    produce(5);
    await settle();
    await settle();
    expect(sent("$/lean/rpc/connect")).toHaveLength(2);
    expect(t.toHost.find((m) => m["id"] === 5)?.["result"]).toMatchObject({ status: "ok" });
  });
});

describe("explain", () => {
  const libraries = [{ name: "Cli", modules: ["Cli"] }] as Library[];

  it("says what there is where a module is not there", () => {
    const lean = "unknown module prefix 'Clo'\n\nNo directory 'Clo' or file 'Clo.olean' in …";
    expect(explain(lean, libraries)).toBe(
      "unknown module Clo. This playground has Cli, besides Lean's own Init, Std and Lean.",
    );
    expect(
      explain("object file '/nix/a/Cli/B.olean' of module Cli.B does not exist", libraries),
    ).toBe("unknown module Cli.B. This playground has Cli, besides Lean's own Init, Std and Lean.");
  });

  it("leaves every other message", () => {
    expect(explain("type mismatch", libraries)).toBe("type mismatch");
  });

  it("shows no place where Lean looked, also where the site added nothing", () => {
    expect(
      explain("unknown module prefix 'Mathlib'\n\nNo directory … entries:\n/nix/store/x", []),
    ).toBe(
      "unknown module Mathlib. This playground has Lean's own Init, Std and Lean, and no other library.",
    );
  });
});
