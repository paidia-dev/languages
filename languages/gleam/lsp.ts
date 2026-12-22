/**
 * The language worker of the Gleam package: Gleam's own language server, the
 * `gleam-language-server` crate of the pinned release, built to WebAssembly
 * (compiler/src/server.rs), behind ./adapter.ts. The editor gets all it offers:
 * diagnostics, hover, completion, signature help, go to definition and to the
 * type's definition, references, highlights, rename, formatting, code actions,
 * document symbols and folding.
 *
 * Each document is a project, made from `project.json` (stdlib.ts): Gleam's
 * `gleam.toml` and `manifest.toml` for it, and the standard library, as
 * `gleam` leaves a project after `gleam add gleam_stdlib`; with the packages a
 * site added in the same way (packages.ts).
 *
 * The file is wasm-bindgen's glue followed by this code (build.ts), one
 * classic script. Programs run in the other worker (run.ts), so a program that
 * never ends costs a restart of that one and not of the editor's server. A
 * panic in the server is a trap that leaves its state half-way: it is thrown
 * from the listener, and the frame restarts the worker.
 */
import type { Endpoint } from "@paidia/worker";
import { adapt } from "./adapter.ts";
import { loadSite, withPackages } from "./packages.ts";

interface Bindings {
  initialise_panic_hook(): void;
  version(): string;
  lsp_start(skeleton: string, params: string): string;
  lsp_handle(message: string): string;
  lsp_pause(): string;
}

declare const wasm_bindgen: ((init: { module_or_path: Promise<Response> }) => Promise<unknown>) &
  Bindings;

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

async function start() {
  const [, project, site] = await Promise.all([
    wasm_bindgen({ module_or_path: fetch("gleam_playground_bg.wasm") }),
    fetch("project.json").then((r) => r.json() as Promise<Record<string, string>>),
    loadSite(),
  ]);
  const skeleton = JSON.stringify(withPackages(project, site.packages));
  wasm_bindgen.initialise_panic_hook();
  adapt(
    host,
    {
      start: (params) => JSON.parse(wasm_bindgen.lsp_start(skeleton, JSON.stringify(params))),
      handle: (message) => JSON.parse(wasm_bindgen.lsp_handle(JSON.stringify(message))),
      pause: () => JSON.parse(wasm_bindgen.lsp_pause()),
    },
    { version: wasm_bindgen.version(), explain: site.explain, close: () => scope.close?.() },
  );
}

scope.playground.starting(start());
