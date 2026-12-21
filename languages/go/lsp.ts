/**
 * The language worker of the Go package: gopls (./server.ts) behind ./adapter.ts. What it offers
 * reaches the editor: diagnostics with the checks of `go vet`, hover, completion with the import it
 * needs, signature help, definitions, references, rename, formatting, code actions, folding.
 */
import type { Endpoint } from "@paidia/worker";
import { adapt } from "./adapter.ts";
import { Files } from "./files.ts";
import { type LibraryIndex, unpack } from "./library.ts";
import { CACHE, install, startServer } from "./server.ts";

const scope = globalThis as unknown as {
  postMessage(message: string): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  close?: () => void;
  playground: { starting(promise: PromiseLike<unknown>): void };
};

const host: Endpoint = {
  post: (message) => scope.postMessage(message),
  listen: (handler) =>
    scope.addEventListener("message", (event) => {
      if (typeof event.data === "string") handler(event.data);
    }),
};

const packed = async (path: string) =>
  unpack(new Uint8Array(await (await fetch(path)).arrayBuffer()));

async function start() {
  const [module, { version }, sources, cache] = await Promise.all([
    fetch("gopls.wasm").then((r) => WebAssembly.compileStreaming(r)),
    fetch("library.json").then((r) => r.json() as Promise<LibraryIndex>),
    packed("sources.pack"),
    packed("cache.pack"),
  ]);
  const files = new Files();
  install(files, sources);
  for (const [path, bytes] of cache) files.write(`${CACHE}/${path}`, bytes);
  const server = startServer(module, files, version);
  adapt(host, server);
  // The error is thrown from a task of its own, since the frame reports a worker's uncaught
  // exception as its failure and not a rejection.
  server.ended.then((why) => {
    setTimeout(() => {
      throw new Error(why);
    });
    setTimeout(() => scope.close?.());
  });
}

scope.playground.starting(start());
