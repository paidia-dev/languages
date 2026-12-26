/**
 * The language worker of the TypeScript package where the browser has JSPI: TypeScript 7's
 * own language server, `tsc --lsp --stdio` from `tsc.wasm` (./process.ts), behind
 * ./adapter.ts. Everything the server offers reaches the editor: diagnostics, hover,
 * completion, signature help, inlay hints, definitions, references, rename, formatting,
 * code actions, semantic tokens, folding.
 *
 * Its file system holds `/tsconfig.json` and the run's environment, `/environment.d.ts`
 * (./tsconfig.ts), and what leads to the types of what the site added, under `/node_modules/`
 * (../javascript/declarations.ts); the documents are the host's, under `/<id>/`, with the files
 * beside them. A classic worker
 * (a module worker made from a blob: URL does not start in Chromium inside the frame's opaque
 * origin).
 */
import type { Endpoint } from "@paidia/worker";
import { siteTypes } from "../javascript/declarations.ts";
import { unsaid } from "../javascript/files.ts";
import type { Language } from "../javascript/language.ts";
import { adapt } from "./adapter.ts";
import { startServer } from "./process.ts";
import { typescript } from "./transpile.ts";
import { startCompiler } from "./tsc.ts";
import { FILES } from "./tsconfig.ts";

const scope = globalThis as unknown as {
  postMessage(message: string): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  close?: () => void;
};

const host: Endpoint = {
  post: (message) => scope.postMessage(message),
  listen: (handler) =>
    scope.addEventListener("message", (event) => {
      if (typeof event.data === "string") handler(event.data);
    }),
};

async function start() {
  const [module, site] = await Promise.all([
    WebAssembly.compileStreaming(fetch("tsc.wasm")),
    siteTypes(),
  ]);
  let deliver: (message: string) => void = () => {};
  const files = [...Object.entries(FILES), ...site.files];
  const server = startServer(module, files, (message) => deliver(message));
  // The run's compiler, a second one beside the server's: only if the files look as if it had to be asked.
  let compiler: Promise<Language> | undefined;
  const language = () => {
    compiler ??= startCompiler({ module }).then(typescript);
    return compiler;
  };
  adapt(
    host,
    {
      post: (message) => server.write(message),
      listen: (handler) => {
        deliver = handler;
      },
    },
    { available: site.available, unsaid: (document) => unsaid(document, ".ts", language) },
  );
  // The server ends on `exit`; when it fails, the error is thrown from a task of its own, since
  // the frame reports a worker's uncaught exception as its failure and not a rejection.
  server.ended.then(
    () => scope.close?.(),
    (error: unknown) => {
      setTimeout(() => {
        throw error;
      });
      setTimeout(() => scope.close?.());
    },
  );
}

self.playground.starting(start());
