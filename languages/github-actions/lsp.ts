/**
 * The editor's worker of the package `github-actions`: GitHub's own language server for workflows, as it is
 * (`@actions/languageserver`). It speaks LSP with whatever port it is given, so all that stands here is the way
 * between that port, which takes objects, and the page, whose messages are text.
 *
 * The server asks GitHub about repositories and actions only once a page gives it a token. It gets none, and
 * the parts that would ask are not in the bundle (offline.ts).
 */
import { initConnection } from "@actions/languageserver/connection";
import {
  BrowserMessageReader,
  BrowserMessageWriter,
  createConnection,
} from "vscode-languageserver/browser";
import { staysHere } from "../native-server.ts";

const { port1: server, port2: own } = new MessageChannel();
const toPage = (message: unknown) => self.postMessage(JSON.stringify(message));

server.onmessage = ({ data }) => toPage(data);
self.addEventListener("message", ({ data }: MessageEvent<string>) => {
  const message = JSON.parse(data) as { id?: unknown; method?: string; params?: object };
  if (staysHere(message, toPage)) return;
  // The server reads its options without asking whether there are any.
  if (message.method === "initialize")
    message.params = { ...message.params, initializationOptions: {} };
  server.postMessage(message);
});

initConnection(createConnection(new BrowserMessageReader(own), new BrowserMessageWriter(own)));
