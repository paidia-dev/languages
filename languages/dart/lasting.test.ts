import { expect, test } from "vitest";
import { lasting } from "./lasting.ts";

type Message = Record<string, unknown> & {
  params?: { textDocument?: { uri: string; text?: string } };
};

/** A server that ends at a document whose text is "deep", behind what brings it back. */
async function fake() {
  const log: string[] = [];
  let servers = 0;
  const server = await lasting(async (output, failed) => {
    const mine = ++servers;
    let isOver = false;
    const send = (message: object) => output(JSON.stringify(message));
    return (text) => {
      if (isOver) return;
      const { id, method, params } = JSON.parse(text) as Message;
      const document = params?.textDocument;
      log.push(`${mine} ${method} ${document?.uri ?? ""}`.trim());
      if (method === "initialize")
        send({ id, result: { capabilities: { textDocumentSync: { change: 2 } } } });
      else if (method === "textDocument/hover") {
        if (document?.uri === "c") {
          isOver = true;
          failed(new Error("no"));
        } else send({ id, result: { contents: "h" } });
      } else if (document && method !== "textDocument/didClose") {
        const changes = params as { contentChanges?: { text: string }[] };
        if ((document.text ?? changes.contentChanges?.[0]?.text) === "deep") {
          isOver = true;
          failed(new RangeError("Maximum call stack size exceeded"));
        } else
          send({
            method: "textDocument/publishDiagnostics",
            params: { uri: document.uri, diagnostics: [] },
          });
      }
    };
  });
  const got: Message[] = [];
  server.listen((text) => got.push(JSON.parse(text)));
  const say = async (message: object) => {
    server.post(JSON.stringify(message));
    await new Promise((resolve) => setTimeout(resolve));
    return got.splice(0);
  };
  const document = (method: string, uri: string, text?: string) =>
    say({
      method: `textDocument/${method}`,
      params: { textDocument: { uri, version: 1, text }, contentChanges: [{ text }] },
    });
  const hover = (id: number, uri: string) =>
    say({ id, method: "textDocument/hover", params: { textDocument: { uri } } });
  const [answer] = await say({ id: 1, method: "initialize" });
  expect(answer).toMatchObject({ result: { capabilities: { textDocumentSync: { change: 1 } } } });
  await say({ method: "initialized" });
  return { log, document, hover };
}
const clean = (uri: string) =>
  expect.objectContaining({ params: { uri, version: 1, diagnostics: [] } });

test("a document that ends the server is left out, with the reason, until it changes", async () => {
  const { log, document, hover } = await fake();
  await document("didOpen", "a", "one");
  log.length = 0;
  const said = await document("didOpen", "b", "deep");
  const message =
    "Dart's language server failed: the program is nested too deep for this browser's stack";
  expect(said).toMatchObject([
    { params: { uri: "a", diagnostics: [] } },
    { params: { uri: "b", version: 1, diagnostics: [{ message }] } },
    { params: { uri: "a", diagnostics: [] } },
  ]);
  expect(log).toEqual([
    "1 textDocument/didOpen b",
    "2 initialize",
    "2 initialized",
    "2 textDocument/didOpen a",
    "2 textDocument/didOpen b",
    "3 initialize",
    "3 initialized",
    "3 textDocument/didOpen a",
  ]);
  expect(await hover(2, "a")).toMatchObject([{ id: 2, result: { contents: "h" } }]);
  expect(await hover(3, "b")).toEqual([{ jsonrpc: "2.0", id: 3, result: null }]);
  expect(await document("didChange", "b", "two")).toEqual([clean("b")]);
  expect(log.at(-1)).toBe("3 textDocument/didOpen b");
});

test("a request that ends the server gets an error, and the documents stay", async () => {
  const { log, document, hover } = await fake();
  await document("didOpen", "c", "one");
  expect(await hover(2, "c")).toMatchObject([
    { id: 2, error: { message: "Dart's language server failed: Error: no" } },
    { params: { uri: "c", diagnostics: [] } },
  ]);
  expect(await document("didChange", "c", "two")).toEqual([clean("c")]);
  expect(log.at(-1)).toBe("2 textDocument/didChange c");
});

test("what comes while the server starts again waits, and a closed document is forgotten", async () => {
  const { log, document } = await fake();
  const opened = document("didOpen", "b", "deep");
  const closed = document("didClose", "b");
  await document("didOpen", "d", "one");
  await Promise.all([opened, closed]);
  expect(log.at(-1)).toBe("3 textDocument/didOpen d");
  expect(log.filter((line) => line.includes("didClose"))).toEqual([]);
});
