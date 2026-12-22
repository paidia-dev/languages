import type { Endpoint } from "@paidia/worker";
import { expect, test } from "vitest";
import { adapt } from "./adapter.ts";

const HOST = "playground:///a/main.dart";
const OTHER = "playground:///b/main.dart";

/** The adapter between two ends that keep what they are sent. */
function between() {
  const end = () => {
    const got: Record<string, unknown>[] = [];
    let handler = (_message: string) => {};
    const endpoint: Endpoint = {
      post: (message) => void got.push(JSON.parse(message)),
      listen: (given) => {
        handler = given;
      },
    };
    return { got, endpoint, say: (message: object) => handler(JSON.stringify(message)) };
  };
  const [host, server] = [end(), end()];
  adapt(host.endpoint, server.endpoint);
  return { host, server };
}
const open = (uri: string) => ({
  method: "textDocument/didOpen",
  params: { textDocument: { uri, text: "" } },
});

test("each document is a program of its own for the server, and keeps its name for the host", () => {
  const { host, server } = between();
  host.say(open(HOST));
  host.say(open(OTHER));
  expect(server.got).toMatchObject([
    { params: { textDocument: { uri: "file:///play/p1/main.dart" } } },
    { params: { textDocument: { uri: "file:///play/p2/main.dart" } } },
  ]);
  const publish = (uri: string) => ({
    method: "textDocument/publishDiagnostics",
    params: { uri, diagnostics: [] },
  });
  server.say(publish("file:///play/p2/main.dart"));
  server.say(publish("file:///play/p9/main.dart"));
  server.say({ method: "$/analyzerStatus", params: { isAnalyzing: true } });
  expect(host.got).toEqual([{ ...publish(OTHER) }]);
});

test("a place in Dart's libraries is outside the documents", () => {
  const { host, server } = between();
  host.say(open(HOST));
  server.say({
    id: 1,
    result: [{ uri: "file:///sdk/lib/core/print.dart" }, { uri: "file:///play/p1/main.dart" }],
  });
  expect(host.got).toEqual([{ id: 1, result: [{ uri: "playground://outside/" }, { uri: HOST }] }]);
});

test("completion offers nothing of another document", () => {
  const { host, server } = between();
  host.say({ id: 7, method: "textDocument/completion", params: { textDocument: { uri: HOST } } });
  server.say({
    id: 7,
    result: {
      items: [
        { label: "print" },
        { label: "mine", detail: "Auto import from '../p2/main.dart'" },
        { label: "Timer", detail: "Auto import from 'dart:async'" },
      ],
    },
  });
  expect(host.got).toMatchObject([{ result: { items: [{ label: "print" }, { label: "Timer" }] } }]);
});

test("a hover names the document as the reader knows it", () => {
  const { host, server } = between();
  host.say({ id: 9, method: "textDocument/hover", params: { textDocument: { uri: HOST } } });
  server.say({ id: 9, result: { contents: { value: "Declared in *p1/main.dart*." } } });
  expect(host.got).toEqual([
    { id: 9, result: { contents: { value: "Declared in *main.dart*." } } },
  ]);
});

test("a type the server cannot tell is not shown", () => {
  const { host, server } = between();
  host.say({ id: 8, method: "textDocument/inlayHint", params: { textDocument: { uri: HOST } } });
  const [known, unknown] = ["int ", "InvalidType "].map((value) => ({ label: [{ value }] }));
  server.say({ id: 8, result: [known, unknown] });
  expect(host.got).toEqual([{ id: 8, result: [known] }]);
});

test("the server is told that it can ask for its settings", () => {
  const { host, server } = between();
  const capabilities = { workspace: { applyEdit: true }, general: {} };
  host.say({ id: 1, method: "initialize", params: { capabilities } });
  expect(server.got).toMatchObject([
    {
      params: {
        capabilities: { workspace: { applyEdit: true, configuration: true }, general: {} },
      },
    },
  ]);
});

test("the server's own requests are answered here, but for an edit", () => {
  const { host, server } = between();
  server.say({ id: 1, method: "client/registerCapability", params: {} });
  server.say({ id: 2, method: "workspace/configuration", params: { items: [{}, {}] } });
  server.say({ id: 3, method: "workspace/applyEdit", params: { edit: { changes: {} } } });
  expect(server.got).toMatchObject([
    { id: 1, result: null },
    { id: 2, result: [{ documentation: "full" }, { documentation: "full" }] },
  ]);
  expect(host.got).toMatchObject([{ id: 3 }]);
});
