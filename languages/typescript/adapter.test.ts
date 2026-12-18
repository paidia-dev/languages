import type { Endpoint } from "@paidia/worker";
import { expect, test } from "vitest";
import { adapt, PREFERENCES } from "./adapter.ts";

/** A JSON-RPC message as the test reads it. */
interface Message {
  jsonrpc?: string;
  id?: number | string | undefined;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
}

/** The adapter between a recording host and a scripted server. */
function connect(answer: (message: Message) => Message[]) {
  const toHost: Message[] = [];
  const toServer: Message[] = [];
  let fromHost: (text: string) => void = () => {};
  let fromServer: (text: string) => void = () => {};
  const host: Endpoint = {
    post: (text) => toHost.push(JSON.parse(text) as Message),
    listen: (handler) => (fromHost = handler),
  };
  const server: Endpoint = {
    post: (text) => {
      const message = JSON.parse(text) as Message;
      toServer.push(message);
      for (const reply of answer(message)) fromServer(JSON.stringify({ jsonrpc: "2.0", ...reply }));
    },
    listen: (handler) => (fromServer = handler),
  };
  adapt(host, server);
  return {
    toHost,
    toServer,
    host: (message: Message) => fromHost(JSON.stringify({ jsonrpc: "2.0", ...message })),
    server: (message: Message) => fromServer(JSON.stringify({ jsonrpc: "2.0", ...message })),
  };
}

const URI = "playground:///typescript/main.ts";
const SERVER_URI = "file:///typescript/main.ts";

test("initialize: the server's capabilities, less pull diagnostics and its extensions", () => {
  const c = connect((m) =>
    m.method === "initialize"
      ? [
          {
            id: m.id,
            result: {
              capabilities: { hoverProvider: true, diagnosticProvider: {}, experimental: {} },
              serverInfo: { name: "typescript", version: "7.1.2" },
            },
          },
        ]
      : [],
  );
  c.host({ id: 1, method: "initialize", params: { capabilities: {} } });
  expect(c.toServer[0]?.params).toMatchObject({ rootUri: "file:///" });
  expect(c.toHost).toEqual([
    {
      jsonrpc: "2.0",
      id: 1,
      result: {
        capabilities: { hoverProvider: true },
        serverInfo: { name: "typescript", version: "7.1.2" },
      },
    },
  ]);
  c.host({ method: "initialized", params: {} });
  expect(c.toServer.at(-1)).toMatchObject({
    method: "workspace/didChangeConfiguration",
    params: { settings: { typescript: PREFERENCES } },
  });
});

test("diagnostics are pulled after each change and pushed at that version only", () => {
  const pulls: Message[] = [];
  const c = connect((m) => {
    if (m.method === "textDocument/diagnostic") pulls.push(m);
    return [];
  });
  const open = { uri: URI, languageId: "typescript", version: 1, text: "let x = ;\n" };
  c.host({ method: "textDocument/didOpen", params: { textDocument: open } });
  expect(c.toServer[0]?.params).toMatchObject({ textDocument: { uri: SERVER_URI } });
  c.host({
    method: "textDocument/didChange",
    params: { textDocument: { uri: URI, version: 2 }, contentChanges: [{ text: "let x;\n" }] },
  });
  const item = (message: string) => ({
    range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
    message,
  });
  // The answer for version 1 comes after version 2 was sent: it is not shown.
  c.server({ id: pulls[0]?.id, result: { kind: "full", items: [item("old")] } });
  c.server({ id: pulls[1]?.id, result: { kind: "full", items: [item("new")] } });
  expect(c.toHost).toEqual([
    {
      jsonrpc: "2.0",
      method: "textDocument/publishDiagnostics",
      params: { uri: URI, version: 2, diagnostics: [item("new")] },
    },
  ]);
});

test("a change pulls every open document, the changed one first; an older pull is dropped", () => {
  const pulls: Message[] = [];
  const c = connect((m) => {
    if (m.method === "textDocument/diagnostic") pulls.push(m);
    return [];
  });
  const A = "playground:///typescript/a.ts";
  const B = "playground:///typescript/b.ts";
  const open = (uri: string, text: string) =>
    c.host({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "typescript", version: 1, text } },
    });
  open(A, "export const x = 1;\n");
  open(B, 'import { x } from "./a.ts";\nconst n: number = x;\n');
  const before = pulls.length;
  c.host({
    method: "textDocument/didChange",
    params: {
      textDocument: { uri: A, version: 2 },
      contentChanges: [{ text: 'export const x = "one";\n' }],
    },
  });
  const after = pulls.slice(before);
  const uriOf = (m: Message) => (m.params?.["textDocument"] as { uri?: string } | undefined)?.uri;
  expect(after.map(uriOf)).toEqual(["file:///typescript/a.ts", "file:///typescript/b.ts"]);
  const item = (message: string) => ({
    range: { start: { line: 1, character: 6 }, end: { line: 1, character: 7 } },
    message,
  });
  // b.ts's answer from before a.ts changed is old; the one after is shown.
  const old = pulls.slice(0, before).filter((m) => uriOf(m) === "file:///typescript/b.ts");
  for (const m of old) c.server({ id: m.id, result: { kind: "full", items: [] } });
  c.server({ id: after[1]?.id, result: { kind: "full", items: [item("string is not number")] } });
  expect(c.toHost).toEqual([
    {
      jsonrpc: "2.0",
      method: "textDocument/publishDiagnostics",
      params: { uri: B, version: 1, diagnostics: [item("string is not number")] },
    },
  ]);
});

test("the server's requests are answered here; a place outside the documents is outside", () => {
  const c = connect(() => []);
  c.host({
    method: "textDocument/didOpen",
    params: { textDocument: { uri: URI, languageId: "typescript", version: 1, text: "" } },
  });
  c.server({
    id: 7,
    method: "workspace/configuration",
    params: { items: [{ section: "typescript" }] },
  });
  c.server({ id: 8, method: "client/registerCapability", params: { registrations: [] } });
  c.server({ method: "window/logMessage", params: { type: 3, message: "hello" } });
  expect(c.toServer.filter((m) => m.id === 7 || m.id === 8)).toEqual([
    { jsonrpc: "2.0", id: 7, result: [PREFERENCES] },
    { jsonrpc: "2.0", id: 8, result: null },
  ]);
  c.host({ id: 2, method: "textDocument/definition", params: { textDocument: { uri: URI } } });
  c.server({
    id: 2,
    result: [{ uri: "bundled:///libs/lib.es5.d.ts" }, { uri: SERVER_URI }],
  });
  expect(c.toHost.filter((m) => m.id === 2)).toEqual([
    { jsonrpc: "2.0", id: 2, result: [{ uri: "playground://outside/" }, { uri: URI }] },
  ]);
});
