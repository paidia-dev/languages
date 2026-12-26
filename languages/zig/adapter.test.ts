import type { Diagnostic } from "@paidia/worker";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { adapt } from "./adapter.ts";
import type { Json } from "./server.ts";
import type { Source } from "./source.ts";

const URI = "playground:///x/main.zig";
const at = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
const wrong = (message: string, severity: 1 | 4 = 1): Diagnostic => ({
  range: at,
  severity,
  message,
});

/** A page and a server that says `found` of each text, and what the compiler was asked. */
function connected(found: (text: string) => Diagnostic[] = () => []) {
  let hear = (_: string) => {};
  const page: Json[] = [];
  const server: Json[] = [];
  const checked: Source[] = [];
  let compiler = (_: Source): Promise<Diagnostic[]> => Promise.resolve([]);
  adapt(
    {
      post: (message) => page.push(JSON.parse(message)),
      listen: (handler) => {
        hear = handler;
      },
    },
    {
      send(message) {
        server.push(message);
        const { method, id, params } = message as { method: string; id?: number; params: Json };
        if (method === "initialize")
          return [{ id, result: { capabilities: { hoverProvider: true } } }];
        if (method === "textDocument/definition")
          return [
            {
              id,
              result: {
                uri: (params["textDocument"] as { uri: string }).uri.replace("main", "words"),
                range: at,
              },
            },
          ];
        if (method === "textDocument/hover")
          return [
            { method: "window/logMessage", params: {} },
            {
              id,
              result: {
                contents: {
                  kind: "markdown",
                  value:
                    "a\n\nGo to [T](file:///lib/std/a.zig#L1)\n\nIts words.\n\nb\n\nGo to [U](file:///p1/main.zig#L2)",
                },
              },
            },
          ];
        if (method !== "textDocument/didOpen" && method !== "textDocument/didChange") return [];
        const { uri, text = "changed" } = params["textDocument"] as { uri: string; text?: string };
        return [
          { method: "textDocument/publishDiagnostics", params: { uri, diagnostics: found(text) } },
        ];
      },
    },
    (source) => {
      checked.push(source);
      return compiler(source);
    },
  );
  const say = (method: string, params: Json, id?: number) =>
    hear(JSON.stringify({ jsonrpc: "2.0", method, params, ...(id === undefined ? {} : { id }) }));
  return {
    say,
    page,
    server,
    checked,
    compiles: (answer: typeof compiler) => {
      compiler = answer;
    },
    open: (text: string) =>
      say("textDocument/didOpen", {
        textDocument: { uri: URI, languageId: "zig", version: 1, text },
      }),
    change: (version: number, text: string) =>
      say("textDocument/didChange", {
        textDocument: { uri: URI, version },
        contentChanges: [{ text }],
      }),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test("an error of the text is told at once, and the compiler is not asked", async () => {
  const { open, page, checked } = connected(() => [wrong("expected ';'")]);
  open("x");
  expect(page).toMatchObject([
    { params: { uri: URI, version: 1, diagnostics: [{ message: "expected ';'" }] } },
  ]);
  await vi.runAllTimersAsync();
  expect([page.length, checked.length]).toEqual([1, 0]);
});

test("the compiler's errors come with the server's notes, for the newest text only", async () => {
  const { open, change, page, checked, compiles } = connected(() => [wrong("a style", 4)]);
  let answer = (_: Diagnostic[]) => {};
  compiles(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  open("one");
  await vi.advanceTimersByTimeAsync(1000);
  const first = answer;
  change(2, "two");
  first([wrong("of the first")]);
  await vi.advanceTimersByTimeAsync(1000);
  answer([wrong("of the second")]);
  await vi.runAllTimersAsync();
  expect(checked.map((source) => source.text)).toEqual(["one", "two"]);
  expect(page).toMatchObject([
    { params: { version: 2, diagnostics: [{ message: "a style" }, { message: "of the second" }] } },
  ]);
  expect(page).toHaveLength(1);
});

test("the files beside the code are the server's and the compiler's, and go with the document", async () => {
  const { say, open, server, checked } = connected();
  const files = [
    { name: "words.zig", text: "pub const a = 1;" },
    { name: "a.txt", text: "A" },
  ];
  say("playground/documentContext", {
    textDocument: { uri: URI, version: 1 },
    firstLine: 2,
    files,
  });
  open("text");
  await vi.runAllTimersAsync();
  say("textDocument/didClose", { textDocument: { uri: URI } });
  const seen = server.map((message) => {
    const { textDocument } = message["params"] as { textDocument: { uri: string } };
    return [message["method"], textDocument.uri];
  });
  expect(seen).toEqual([
    ["textDocument/didOpen", "file:///p1/words.zig"],
    ["textDocument/didOpen", "file:///p1/main.zig"],
    ["textDocument/didClose", "file:///p1/words.zig"],
    ["textDocument/didClose", "file:///p1/main.zig"],
  ]);
  expect(checked[0]).toMatchObject({ files, firstLine: 2 });
});

test("answers: the capability, a place in a file beside the code, hover without links", () => {
  const { say, open, page, server } = connected();
  say(
    "initialize",
    { rootUri: "x", capabilities: { workspace: { configuration: true }, a: 1 } },
    1,
  );
  expect(server[0]?.["params"]).toEqual({ processId: null, rootUri: null, capabilities: { a: 1 } });
  open("x");
  const position = { line: 0, character: 0 };
  say("textDocument/definition", { textDocument: { uri: URI }, position }, 2);
  say("textDocument/hover", { textDocument: { uri: URI }, position }, 3);
  const answers = page.filter((message) => "id" in message);
  expect(answers).toMatchObject([
    { result: { capabilities: { experimental: { playground: { version: 1 } } } } },
    { result: { uri: "playground:///x/words.zig" } },
    { result: { contents: { value: "a\n\nIts words.\n\nb" } } },
  ]);
});
