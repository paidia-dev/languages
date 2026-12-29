/**
 * The editor's worker of the package `alphatex`: alphaTab's own language server, as it is. It speaks LSP with
 * whatever port it is given, so all that stands here is the way between that port, which takes objects, and the
 * page, whose messages are text.
 *
 * The server answers with its diagnostics when it is asked (`textDocument/diagnostic`), and the page waits to be
 * told them. So this asks after each change, and tells the page the answer.
 */
import { startWebWorkerLanguageServer } from "@coderline/alphatab-language-server/server/browser";
import { staysHere } from "../native-server.ts";

interface Message {
  id?: unknown;
  method?: string;
  params?: { textDocument?: { uri: string; version?: number } };
  result?: { items?: unknown[] };
}

const { port1: server, port2: own } = new MessageChannel();
const toPage = (message: unknown) => self.postMessage(JSON.stringify(message));

/** The documents whose diagnostics are asked for, by the id of the question. The page's own ids are numbers. */
const asked = new Map<unknown, { uri: string; version?: number }>();
let questions = 0;

server.onmessage = ({ data }: MessageEvent<Message>) => {
  const document = asked.get(data.id);
  if (!document) return toPage(data);
  asked.delete(data.id);
  const params = { ...document, diagnostics: data.result?.items ?? [] };
  toPage({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params });
};

self.addEventListener("message", ({ data }: MessageEvent<string>) => {
  const message = JSON.parse(data) as Message;
  if (staysHere(message, toPage)) return;
  server.postMessage(message);
  const document = message.params?.textDocument;
  if (!document || !/^textDocument\/did(Open|Change)$/.test(message.method ?? "")) return;
  const { uri, version } = document;
  const id = `diagnostics ${questions++}`;
  asked.set(id, { uri, ...(version === undefined ? {} : { version }) });
  const params = { textDocument: { uri } };
  server.postMessage({ jsonrpc: "2.0", id, method: "textDocument/diagnostic", params });
});

startWebWorkerLanguageServer(own, own);
