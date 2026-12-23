import type { Endpoint } from "@paidia/worker";
import { expect, test } from "vitest";
import { adapt } from "./adapter.ts";
import { LIBRARY } from "./go-command.ts";

interface Message {
  jsonrpc?: string;
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
}

const SOURCES = new Map([["fmt/print.go", "package fmt\n\nfunc Println() {}\n"]]);

function connect() {
  const toHost: Message[] = [];
  const toServer: Message[] = [];
  let fromHost: (text: string) => void = () => {};
  let fromServer: (text: string) => void = () => {};
  const host: Endpoint = {
    post: (text) => toHost.push(JSON.parse(text) as Message),
    listen: (handler) => (fromHost = handler),
  };
  const server: Endpoint = {
    post: (text) => toServer.push(JSON.parse(text) as Message),
    listen: (handler) => (fromServer = handler),
  };
  adapt(host, server, "", (path) =>
    path.startsWith(LIBRARY) ? SOURCES.get(path.slice(LIBRARY.length)) : undefined,
  );
  return {
    toHost,
    toServer,
    host: (m: Message) => fromHost(JSON.stringify({ jsonrpc: "2.0", ...m })),
    server: (m: Message) => fromServer(JSON.stringify({ jsonrpc: "2.0", ...m })),
  };
}

test("a definition in the library is a place with its path, and its text is asked of the worker", () => {
  const c = connect();
  c.host({ id: 1, method: "initialize", params: {} });
  c.server({ id: 1, result: { capabilities: { workspace: { workspaceFolders: {} } } } });
  expect(c.toHost[0]?.result).toMatchObject({
    capabilities: { workspace: { textDocumentContent: { schemes: ["playground"] } } },
  });

  c.host({
    id: 2,
    method: "textDocument/definition",
    params: {
      textDocument: { uri: "playground:///go/main.go" },
      position: { line: 0, character: 0 },
    },
  });
  c.server({
    id: 2,
    result: [
      { uri: `file://${LIBRARY}fmt/print.go`, range: {} },
      { uri: "file:///elsewhere/x.go", range: {} },
    ],
  });
  expect(c.toHost[1]?.result).toEqual([
    { uri: "playground://outside/fmt/print.go", range: {} },
    { uri: "playground://outside/", range: {} },
  ]);

  const asked = c.toServer.length;
  c.host({
    id: 3,
    method: "workspace/textDocumentContent",
    params: { uri: "playground://outside/fmt/print.go" },
  });
  c.host({
    id: 4,
    method: "workspace/textDocumentContent",
    params: { uri: "playground://outside/../etc/x" },
  });
  c.host({
    id: 5,
    method: "workspace/textDocumentContent",
    params: { uri: "playground://outside/" },
  });
  expect(c.toHost.slice(2)).toEqual([
    { jsonrpc: "2.0", id: 3, result: { text: "package fmt\n\nfunc Println() {}\n" } },
    { jsonrpc: "2.0", id: 4, result: null },
    { jsonrpc: "2.0", id: 5, result: null },
  ]);
  expect(c.toServer.length).toBe(asked);
});
