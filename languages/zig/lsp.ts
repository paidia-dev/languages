/**
 * The language worker of the Zig package: Zig's language server (./server.ts) behind ./adapter.ts,
 * and the compiler for the errors that need types.
 *
 * The run worker is a separate one (./run.ts), so that a program that never ends restarts the runner
 * and not the editor.
 */
import type { Endpoint } from "@paidia/worker";
import { available, listLibraries } from "../libraries.ts";
import { adapt } from "./adapter.ts";
import { loadCompiler } from "./compiler.ts";
import { diagnostics, said } from "./messages.ts";
import { Server } from "./server.ts";
import type { Source } from "./source.ts";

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
  const libraries = await listLibraries();
  const [module, compiler] = await Promise.all([
    WebAssembly.compileStreaming(fetch("zls.wasm")),
    loadCompiler(libraries.flatMap((l) => l.files)),
  ]);

  const check = (source: Source, wanted: () => boolean) =>
    compiler.exclusive(async () => {
      const { main, tests } = source.parts;
      for (const what of [
        ...(main ? ["build-exe" as const] : []),
        ...(tests || !main ? ["test" as const] : []),
      ]) {
        if (!wanted()) return [];
        const ran = await compiler.build(source, { what, check: true });
        const found = said(ran, source);
        if (libraries.length > 0)
          for (const message of found)
            if (message.message.startsWith("no module named"))
              message.notes.push(`this page has the modules ${available(libraries)}`);
        if (found.length > 0) return diagnostics(found, source);
      }
      return [];
    });
  adapt(host, new Server(module, compiler.tree), check);
}

scope.playground.starting(start());
