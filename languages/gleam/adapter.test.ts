import type { Endpoint } from "@paidia/worker";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { adapt, PAUSE_MS, type Server, toServer } from "./adapter.ts";

type Json = Record<string, unknown>;

const URI = "playground:///gleam/main.gleam";
const SERVER_URI = "file:///gleam/main/src/main.gleam";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** The adapter between a recording host and a scripted server. */
function connect(server: Partial<Server> = {}) {
  const toHost: Json[] = [];
  const handled: Json[] = [];
  let fromHost: (text: string) => void = () => {};
  const host: Endpoint = {
    post: (text) => toHost.push(JSON.parse(text) as Json),
    listen: (handler) => (fromHost = handler),
  };
  let closed = false;
  adapt(
    host,
    {
      start: () => ({ hoverProvider: true, workspace: { fileOperations: {} } }),
      pause: () => [],
      ...server,
      handle: (message) => {
        handled.push(message);
        return server.handle?.(message) ?? [];
      },
    },
    { version: "1.19.2", close: () => (closed = true) },
  );
  return {
    toHost,
    handled,
    closed: () => closed,
    host: (message: Json) => fromHost(JSON.stringify({ jsonrpc: "2.0", ...message })),
  };
}

const open = (version = 1) => ({
  method: "textDocument/didOpen",
  params: { textDocument: { uri: URI, languageId: "gleam", version, text: "pub fn main() {}" } },
});

test("a document is the module `main` of a project of its own", () => {
  expect(toServer(URI)).toBe(SERVER_URI);
  expect(toServer("playground:///check/p1.gleam")).toBe("file:///check/p1/src/main.gleam");
});

test("the handshake and the end are the worker's", () => {
  const c = connect();
  c.host({ id: 1, method: "initialize", params: { capabilities: {} } });
  c.host({ method: "initialized", params: {} });
  c.host({ id: 2, method: "shutdown" });
  c.host({ method: "exit" });
  expect(c.toHost).toEqual([
    {
      jsonrpc: "2.0",
      id: 1,
      result: {
        capabilities: { hoverProvider: true },
        serverInfo: { name: "gleam", version: "1.19.2" },
      },
    },
    { jsonrpc: "2.0", id: 2, result: null },
  ]);
  expect(c.handled).toEqual([]);
  expect(c.closed()).toBe(true);
});

test("URIs both ways; a place outside the documents", () => {
  const c = connect({
    handle: (message) =>
      message["method"] === "textDocument/definition"
        ? [
            {
              jsonrpc: "2.0",
              id: message["id"],
              result: [
                { uri: SERVER_URI, range: {} },
                { uri: "file:///gleam/main/build/packages/gleam_stdlib/src/gleam/io.gleam" },
              ],
            },
          ]
        : [],
  });
  c.host(open());
  c.host({ id: 7, method: "textDocument/definition", params: { textDocument: { uri: URI } } });
  expect(c.handled[0]).toMatchObject({ params: { textDocument: { uri: SERVER_URI } } });
  expect(c.toHost.find((m) => m["id"] === 7)).toEqual({
    jsonrpc: "2.0",
    id: 7,
    result: [{ uri: URI, range: {} }, { uri: "playground://outside/" }],
  });
});

test("diagnostics: after a pause, at the document's version; none for a clean one", () => {
  let errors = true;
  const c = connect({
    pause: () =>
      errors
        ? [
            { method: "$/progress", params: {} },
            {
              method: "textDocument/publishDiagnostics",
              params: { uri: SERVER_URI, diagnostics: [{ message: "Type mismatch" }] },
            },
          ]
        : [],
  });
  c.host(open(3));
  expect(c.toHost).toEqual([]);
  vi.advanceTimersByTime(PAUSE_MS);
  expect(c.toHost).toEqual([
    {
      jsonrpc: "2.0",
      method: "textDocument/publishDiagnostics",
      params: { uri: URI, version: 3, diagnostics: [{ message: "Type mismatch" }] },
    },
  ]);
  errors = false;
  c.host({
    method: "textDocument/didChange",
    params: { textDocument: { uri: URI, version: 4 }, contentChanges: [{ text: "" }] },
  });
  vi.advanceTimersByTime(PAUSE_MS);
  expect(c.toHost[1]).toEqual({
    jsonrpc: "2.0",
    method: "textDocument/publishDiagnostics",
    params: { uri: URI, version: 4, diagnostics: [] },
  });
  // A closed document's diagnostics stay in the worker.
  c.host({ method: "textDocument/didClose", params: { textDocument: { uri: URI } } });
  vi.advanceTimersByTime(PAUSE_MS);
  expect(c.toHost).toHaveLength(2);
});

test("a request the server lacks: MethodNotFound, and nothing compiled", () => {
  const c = connect();
  c.host(open());
  c.host({
    method: "textDocument/didChange",
    params: { textDocument: { uri: URI, version: 2 }, contentChanges: [{ text: "" }] },
  });
  c.host({ id: 9, method: "textDocument/inlayHint", params: { textDocument: { uri: URI } } });
  expect(c.toHost).toEqual([
    {
      jsonrpc: "2.0",
      id: 9,
      error: { code: -32601, message: "Unhandled method textDocument/inlayHint" },
    },
  ]);
});
