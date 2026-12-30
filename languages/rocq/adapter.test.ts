import { ErrorCodes } from "@paidia/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOO_LONG } from "../_remote/messages.ts";
import { adapt } from "./adapter.ts";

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
  // What the adapter does with its own document is no part of these tests.
  const isBlank = (m: Json) =>
    (m["params"] as { textDocument?: { uri?: string } } | undefined)?.textDocument?.uri ===
    "file:///work/blank.v";
  const toBlank: Json[] = [];
  adapt({
    host: {
      post: (m) => toHost.push(JSON.parse(m) as Json),
      listen: (h) => {
        fromHost = h;
      },
    },
    server: {
      post: (m) => {
        const message = JSON.parse(m) as Json;
        (isBlank(message) ? toBlank : toServer).push(message);
      },
      listen: (h) => {
        fromServer = h;
      },
    },
    root: "file:///work/",
    theories: { roots: ["Stdlib", "Mine"], modules: ["Mine.Pair"] },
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
  let version = 1;
  const edit = (text: string) =>
    host({
      method: "textDocument/didChange",
      params: { textDocument: { uri, version: ++version }, contentChanges: [{ text }] },
    });
  const close = () => host({ method: "textDocument/didClose", params: { textDocument: { uri } } });
  const publish = (...diagnostics: Json[]) => publishFor(file, ...diagnostics);
  const publishFor = (uri: string, ...diagnostics: Json[]) =>
    server({ method: "textDocument/publishDiagnostics", params: { uri, version, diagnostics } });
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
  return {
    toHost,
    toServer,
    toBlank,
    host,
    server,
    open,
    edit,
    close,
    publish,
    publishFor,
    progress,
    eager,
    heard,
    answer,
  };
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
    t.host({ id: 5, method: "textDocument/documentSymbol", params: { textDocument: { uri } } });
    t.server({ id: 5, result: [{ uri: file }, { targetUri: "file:///nix/store/x/Nat.v" }] });
    expect(t.toHost.at(-1)?.["result"]).toEqual([{ uri }, { targetUri: "playground://outside/" }]);
  });

  it("answers itself what coq-lsp does not know, since each request stops the sentence it is at", () => {
    const t = harness();
    t.server({ id: 1, result: { capabilities: { documentSymbolProvider: true } } });
    t.open("");
    const about = { params: { textDocument: { uri } } };
    t.host({ id: 5, method: "textDocument/rename", ...about });
    t.host({ id: 6, method: "x/unknown", ...about });
    t.host({ id: 7, method: "textDocument/documentSymbol", ...about });
    const { MethodNotFound: code } = ErrorCodes;
    expect(t.toHost.slice(-2)).toMatchObject([
      { id: 5, error: { code } },
      { id: 6, error: { code } },
    ]);
    expect(t.toServer.filter((m) => Number(m["id"]) > 1)).toMatchObject([{ id: 7 }]);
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
  });

  it("hears long diagnostics at the end of a check, until the text changes", () => {
    const t = harness();
    t.open("Search _.");
    t.publish(said("x".repeat(200_000)));
    t.publish(said("short"));
    expect(t.eager()).toEqual([false]);
    t.edit("Search nat.");
    expect(t.toServer.slice(-2).map((m) => m["method"])).toEqual([
      "workspace/didChangeConfiguration",
      "textDocument/didChange",
    ]);
    expect(t.eager()).toEqual([false, true]);
    // What stands for a list that was too long to read is short itself.
    t.publish({ ...said("The language server answered with 80 MiB", 1), code: TOO_LONG });
    expect(t.eager()).toEqual([false, true, false]);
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

  describe.each([
    ["changed", "the document changed", (t: ReturnType<typeof harness>) => t.edit("Check 0.")],
    ["was closed", "the document was closed", (t: ReturnType<typeof harness>) => t.close()],
  ])("answers a request whose document %s meanwhile:", (_, message, happen) => {
    const goals = { output: "goals", range: { start: at, end: at } };
    const other = { output: "run", textDocument: { uri, text: "Check 1." } };
    const detail = { output: "goals", item: "goals@0:0", tag: "0.0:x" };
    it.each([
      ["a run", "playground/produce", { output: "run" }, "coq/getDocument"],
      ["a run of another text", "playground/produce", other, "coq/getDocument"],
      ["goals", "playground/produce", goals, "proof/goals"],
      ["a step", "playground/step", { to: "next" }, "coq/getDocument"],
      ["a name's detail", "playground/inspect", detail, "proof/goals"],
      ["hover", "textDocument/hover", { position: at }, "proof/goals"],
      ["one of coq-lsp's own", "textDocument/documentSymbol", {}, "textDocument/documentSymbol"],
    ])("%s", async (_, method, params, asked) => {
      const t = harness();
      t.open("Check nat.");
      t.publish(said("nat : Set"));
      t.host({ id: 2, method, params: { textDocument: { uri }, ...params } });
      const request = t.toServer.at(-1);
      expect(request?.["method"]).toBe(asked);
      happen(t);
      await vi.advanceTimersByTimeAsync(0);
      const answers = () => t.toHost.filter((m) => m["method"] === undefined);
      const error = { code: ErrorCodes.ContentModified, message };
      expect(answers().at(-1)).toEqual({ jsonrpc: "2.0", id: 2, error });
      // What coq-lsp says of it afterwards is not another answer.
      const count = answers().length;
      t.server({ id: request?.["id"], error: { code: -32802, message: "Request got old" } });
      await vi.advanceTimersByTimeAsync(0);
      expect(answers()).toHaveLength(count);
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

  it("offers no symbols after a conjunction, where Enter begins a new line", async () => {
    const t = harness();
    t.open("Check \\.\nLemma a : True /\\");
    const complete = (id: number, line: number, character: number) =>
      t.host({
        id,
        method: "textDocument/completion",
        params: { textDocument: { uri }, position: { line, character } },
      });
    complete(2, 1, 17);
    expect(t.toHost.at(-1)).toMatchObject({ id: 2, result: [] });
    complete(3, 0, 7);
    expect(await t.answer({ result: {} })).toBe("proof/goals");
    expect(t.toServer.at(-1)).toMatchObject({ id: 3, method: "textDocument/completion" });
  });

  it("answers what waits when Rocq's check ends at an anomaly", async () => {
    const t = harness();
    t.open("Check 0.\nEval compute in big.\nCheck 1.");
    const produce = (id: number, output: string) =>
      t.host({
        id,
        method: "playground/produce",
        params: { output, textDocument: { uri }, range: { start: { line: 2, character: 0 } } },
      });
    produce(2, "run");
    produce(3, "goals");
    t.host({
      id: 4,
      method: "textDocument/completion",
      params: { textDocument: { uri }, position: { line: 2, character: 0 } },
    });
    await vi.advanceTimersByTimeAsync(0);
    t.publish(said("0 : nat"), said("Stack overflow.", 1));
    const idle = async () => {
      t.server({ method: "$/coq/serverStatus", params: { status: "Idle" } });
      await vi.advanceTimersByTimeAsync(200);
    };
    const answers = () => t.toHost.filter((m) => (m["id"] as number) > 1);
    // Idle for a moment, while the check goes on: the document asked for is answered at its end.
    await idle();
    await t.answer({ result: { spans: [], completed: { status: ["Stopped"] } } });
    expect(answers()).toEqual([]);
    await idle();
    await t.answer({ result: { spans: [], completed: { status: ["Failed"] } } });
    const code = ErrorCodes.RequestFailed;
    expect(answers()).toHaveLength(3);
    expect(answers()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 2, result: expect.objectContaining({ status: "error" }) }),
        expect.objectContaining({ id: 3, error: expect.objectContaining({ code }) }),
        expect.objectContaining({ id: 4, error: expect.objectContaining({ code }) }),
      ]),
    );
    // Nothing waits any more, so that nothing is asked.
    const before = t.toServer.length;
    await idle();
    expect(t.toServer).toHaveLength(before);
  });

  it("does not answer a run of a new text with where the old one's check ended", async () => {
    const t = harness();
    const run = (id: number) =>
      t.host({
        id,
        method: "playground/produce",
        params: { output: "run", textDocument: { uri } },
      });
    const failed = { spans: [], completed: { status: ["Failed"] } };
    t.open("Eval compute in big.");
    run(2);
    t.server({ method: "$/coq/serverStatus", params: { status: "Idle" } });
    await vi.advanceTimersByTimeAsync(200);
    const asked = t.toServer.at(-1);
    expect(asked?.["method"]).toBe("coq/getDocument");
    // Before the answer comes, the reader edits and runs again.
    t.edit("Check 6. Check nonsense.");
    run(3);
    t.server({ id: asked?.["id"], result: failed });
    await vi.advanceTimersByTimeAsync(0);
    const answerTo = (id: number) => t.toHost.find((m) => m["id"] === id);
    expect(answerTo(2)?.["error"]).toMatchObject({ code: ErrorCodes.ContentModified });
    expect(answerTo(3)).toBeUndefined();
    t.publish(said("6 : nat"), said("nonsense was not found", 1));
    await t.answer({ result: { spans: [], completed: { status: ["Yes"] } } });
    expect(answerTo(3)?.["result"]).toMatchObject({ status: "error" });
  });

  it("asks again about a place that Rocq came to before an anomaly", async () => {
    const t = harness();
    t.open("Check 0.\nEval compute in big.\nCheck 1.");
    const goals = (id: number, line: number) =>
      t.host({
        id,
        method: "playground/produce",
        params: {
          output: "goals",
          textDocument: { uri },
          range: { start: { line, character: 0 } },
        },
      });
    goals(2, 0);
    goals(3, 2);
    t.server({ method: "$/coq/serverStatus", params: { status: "Idle" } });
    await vi.advanceTimersByTimeAsync(200);
    const range = { start: at, end: { line: 1, character: 20 } };
    await t.answer({ result: { spans: [], completed: { status: ["Failed"], range } } });
    const answerTo = (id: number) => t.toHost.find((m) => m["id"] === id);
    expect(answerTo(3)?.["error"]).toMatchObject({ code: ErrorCodes.RequestFailed });
    expect(answerTo(2)).toBeUndefined();
    expect(await t.answer({ result: {} })).toBe("proof/goals");
    expect(answerTo(2)?.["result"]).toMatchObject({ status: "ok" });
  });

  describe("gives the same goals however far coq-lsp has checked:", () => {
    // The last sentence begins where the one before it ends.
    const text = "Goal A. Proof. { idtac. }exact I.";
    const spans = ["Goal A.", "Proof.", "{", "idtac.", "}", "exact I."].map((sentence) => {
      const start = text.indexOf(sentence);
      return { sentence, start, end: start + sentence.length };
    });
    const place = (character: number) => ({ line: 0, character });
    /** coq-lsp's answer about a place once it has checked `spans`, as its `Info.find` looks for it. */
    const said = (checked: typeof spans, params: Json) => {
      const { character } = params["position"] as typeof at;
      const inside = checked.find((s) => s.start <= character && character < s.end);
      const last = checked.findLast(
        (s) => (params["mode"] === "Prev" ? s.end : s.start) <= character,
      );
      return {
        ...(last && { goals: { goals: [{ hyps: [], ty: `after ${last.sentence}` }] } }),
        ...(inside && {
          range: { start: place(inside.start), end: place(inside.end) },
          messages: [`${inside.sentence} says this`],
        }),
      };
    };
    it.each([
      ["the start of the text", 0, "No proof is open here."],
      ["the end of a sentence", 7, "after Goal A."],
      ["the start of a sentence", 8, "after Goal A."],
      ["a place in a sentence", 9, "after Proof."],
      ["the end of a sentence where the next one begins", 25, "after }"],
    ])("%s", async (_, character, expected) => {
      // It answers as soon as the last sentence that it has checked ends at the place or later.
      const ready = [0, 1, 2, 3, 4, 5, 6].filter((n) => character <= (spans[n - 1]?.end ?? 0));
      expect(ready.length).toBeGreaterThan(1);
      const shown = [];
      for (const n of ready) {
        const t = harness();
        t.open(text);
        const range = { start: place(character), end: place(character) };
        const params = { output: "goals", textDocument: { uri }, range };
        t.host({ id: 2, method: "playground/produce", params });
        while (t.toHost.at(-1)?.["id"] !== 2) {
          const asked = t.toServer.at(-1)?.["params"] as Json;
          await t.answer({ result: said(spans.slice(0, n), asked) });
        }
        const result = t.toHost.at(-1)?.["result"] as { items: { data: string }[] } | undefined;
        shown.push(result?.items.map(({ data }) => data).join(""));
      }
      expect(new Set(shown).size).toBe(1);
      expect(shown[0]).toContain(expected);
    });
  });

  it("says that a run begins once coq-lsp is at its text", () => {
    const t = harness();
    t.open("Check 1.");
    const textDocument = { uri };
    const run = (id: number, given: Json = {}) =>
      t.host({
        id,
        method: "playground/produce",
        params: { output: "run", textDocument, trigger: "run", ...given },
      });
    const begun = () => t.heard("playground/items");
    run(2);
    run(3, { textDocument: { uri, text: "Check 2." } });
    expect(begun()).toEqual([]);
    t.progress(0);
    t.publish();
    expect(begun()).toEqual([{ request: 2, items: [] }]);
    const opened = t.toServer.filter((m) => m["method"] === "textDocument/didOpen");
    const [, copy] = opened.map((m) => m["params"] as { textDocument: { uri: string } });
    t.server({
      method: "textDocument/publishDiagnostics",
      params: { uri: copy?.textDocument.uri, version: 1, diagnostics: [] },
    });
    expect(begun().slice(1)).toEqual([{ request: 3, items: [] }]);
  });

  describe("a document that coq-lsp could not begin", () => {
    const failed = {
      result: { spans: [], completed: { status: ["Failed"], range: { start: at, end: at } } },
    };
    const reason = said("Doc.create, internal error: A Rocq plugin was loaded inside a scope", 1);
    const opened = (t: ReturnType<typeof harness>) =>
      t.toServer
        .filter((m) => m["method"] === "textDocument/didOpen")
        .map((m) => (m["params"] as { textDocument: { uri: string } }).textDocument.uri);
    const begin = () => {
      const t = harness();
      t.open("Theorem g : 1 = 2. Proof. reflexivity. Qed.");
      const params = { output: "run", textDocument: { uri } };
      t.host({ id: 2, method: "playground/produce", params });
      return { t, answerOf: () => t.toHost.find((m) => m["id"] === 2) };
    };

    it("gets another name, and the run its result", async () => {
      const { t, answerOf } = begin();
      // The answer comes before what is wrong.
      await t.answer(failed);
      expect(answerOf()).toBeUndefined();
      t.publish(reason);
      expect(opened(t)).toEqual([file, "file:///work/main_2.v"]);
      expect(t.heard("textDocument/publishDiagnostics")).toEqual([]);
      t.publishFor("file:///work/main_2.v", said("Unable to unify", 1));
      await t.answer({ result: { spans: [], completed: { status: ["Yes"] } } });
      expect(answerOf()?.["result"]).toMatchObject({ status: "error" });
    });

    it("is begun again where another text's settings made an error of its first sentence", () => {
      const t = harness();
      const left = said(
        "A Rocq plugin was loaded inside a local scope.\n[summary-out-of-scope]",
        1,
      );
      t.open("Theorem g : 1 = 1. Proof. reflexivity. Qed.");
      t.publish(left);
      expect(opened(t)).toEqual([file, "file:///work/main_2.v"]);
      // Its own settings may make one of it too.
      const own = 'Set Warnings "+all".\nSection S.\nFrom Ltac2 Require Import Ltac2.\nEnd S.';
      t.edit(own);
      const range = { start: { line: 3, character: 0 }, end: { line: 3, character: 6 } };
      t.publishFor("file:///work/main_2.v", { ...left, range });
      expect(opened(t)).toHaveLength(2);
      expect(JSON.stringify(t.heard("textDocument/publishDiagnostics"))).toContain("local scope");
    });

    it("is an error where no name helps", async () => {
      const { t, answerOf } = begin();
      for (let n = 1; n < 10 && !answerOf(); n++) {
        await t.answer(failed);
        t.publishFor(opened(t).at(-1) ?? "", reason);
        await vi.advanceTimersByTimeAsync(0);
      }
      expect(opened(t)).toHaveLength(5);
      const message = expect.stringMatching(/^Rocq could not begin to check this text\./);
      expect(answerOf()?.["error"]).toMatchObject({ message });
    });

    it("cannot come of another text's settings: a sentence of a document without any runs before it", () => {
      const t = harness();
      t.open("Check 0.");
      expect(t.toBlank).toEqual([]);
      t.edit('Set Warnings "+all".');
      const methods = () => t.toBlank.map((m) => m["method"]);
      expect(methods()).toEqual(["textDocument/didOpen", "proof/goals"]);
      const other = { output: "run", textDocument: { uri, text: "Check 1." } };
      t.host({ id: 2, method: "playground/produce", params: other });
      expect(methods()).toHaveLength(3);
    });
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
