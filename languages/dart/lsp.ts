/**
 * The language worker of the Dart package: Dart's own analysis server (./engine/server.dart), as
 * WebAssembly, behind ./adapter.ts. What it offers reaches the editor: diagnostics, hover,
 * completion with the import it needs, signature help, definitions, references, rename, formatting,
 * quick fixes and refactorings, folding, inlay hints.
 */
import type { Endpoint } from "@paidia/worker";
import { compile } from "dart-server";
import { adapt, ROOT } from "./adapter.ts";
import { begin } from "./guard.ts";
import { lasting } from "./lasting.ts";
import { config, type Packages } from "./sources.ts";
import { checkBrowser, setBase } from "./world.ts";

const scope = globalThis as unknown as {
  postMessage(message: string): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  playground: { starting(promise: PromiseLike<unknown>): void };
  dartServer(files: string, output: (message: string) => void): (message: string) => void;
};

const host: Endpoint = {
  post: (message) => scope.postMessage(message),
  listen: (handler) =>
    scope.addEventListener("message", (event) => {
      if (typeof event.data === "string") handler(event.data);
    }),
};

async function start() {
  checkBrowser();
  setBase();
  const [module, library, site] = await Promise.all([
    fetch("server.wasm").then(async (r) => compile(new Uint8Array(await r.arrayBuffer()))),
    fetch("library.json").then((r) => r.json() as Promise<Record<string, string>>),
    fetch("packages.json").then((r) => r.json() as Promise<Packages>),
  ]);
  const files = {
    ...library,
    ...site.files,
    // Also without packages: the server takes no document in a directory that was not there when it
    // looked, once, at the start.
    [`${ROOT}/.dart_tool/package_config.json`]: config(site.packages),
  };
  const all = JSON.stringify(files);
  const server = await lasting(async (output, failed) => {
    const call = begin(failed);
    (await module.instantiate({})).invokeMain();
    const send = scope.dartServer(all, output);
    return (message) => call(() => send(message));
  });
  adapt(host, server, (path) => library[path]);
}

scope.playground.starting(start());
