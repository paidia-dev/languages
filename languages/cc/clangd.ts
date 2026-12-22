/**
 * The language worker of the C and C++ packages where the browser has JSPI: clangd, LLVM's own
 * language server (`clangd.wasm`, modules/languages/_cc/toolchain.nix), behind ./adapter.ts.
 * Everything it offers reaches the editor: errors and warnings with clang's fixes, hover,
 * completion, signatures, inlay hints, definitions, references, rename, formatting, folding,
 * semantic colours. Without JSPI there is ./lsp.ts, on clang alone.
 *
 * clangd reads its messages from standard input and waits there: `fd_read` suspends it
 * (`WebAssembly.Suspending`) until the adapter has one, and the worker is free meanwhile. It
 * runs without threads (`-sync`), over the headers in memory.
 */
import { encodeFrame, FrameDecoder } from "@paidia/protocol";
import type { Endpoint } from "@paidia/worker";
import { adapt } from "./adapter.ts";
import { MAIN } from "./source.ts";
import { untar } from "./tar.ts";
import { FLAGS, LANGUAGE, load, loadProgram, modulesOf } from "./toolchain.ts";
import { Files, Wasi } from "./wasi.ts";
import { configured } from "./worker.ts";

/** The largest message clangd may send: the host's own cap. */
const MAX_BYTES = 16 * 1024 * 1024;

const ARGS = [
  "clangd",
  "-sync",
  "--compile_args_from=lsp",
  "--resource-dir=/resource",
  "--background-index=false",
  "--clang-tidy=false",
  "--pch-storage=memory",
  // `#include` is the reader's to write.
  "--header-insertion=never",
  // Else a label starts with a blank, and the editor finds none by its first letter.
  "--header-insertion-decorators=false",
  "--function-arg-placeholders=0",
  "--limit-results=200",
  "--log=error",
];
/**
 * clangd's own settings. An index of all the standard library takes it many seconds; that an
 * `#include` is not used is no news to someone who has just written it.
 */
const SETTINGS = `
Index:
  Background: Skip
  StandardLibrary: No
Diagnostics:
  UnusedIncludes: None
`;

interface Jspi {
  Suspending: new (f: (...args: never[]) => unknown) => (...args: never[]) => number;
  promising: (f: unknown) => () => Promise<void>;
}

const scope = globalThis as unknown as {
  postMessage(message: string): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  close(): void;
};
const host: Endpoint = {
  post: (message) => scope.postMessage(message),
  listen: (handler) =>
    scope.addEventListener("message", (event) => {
      if (typeof event.data === "string") handler(event.data);
    }),
};

configured(async ({ id, version }) => {
  const { module, archives } = await loadProgram("clangd.wasm", id);
  const files = new Files();
  for (const archive of archives)
    for (const [path, content] of untar(archive)) files.write(path, content);
  files.write(".clangd", SETTINGS);

  const { driver, flags } = LANGUAGE[id];
  const server = adapt(host, {
    serverInfo: { name: id, version },
    main: MAIN[id],
    modules: (text) => modulesOf(id, text, files, load),
    command: (file, modules) => [driver, ...FLAGS, ...flags, ...modules, file],
    opened: (path) => files.write(path, ""),
    close: () => scope.close(),
  });

  const jspi = WebAssembly as unknown as Jspi;
  const stdin: { rest: Uint8Array } = { rest: new Uint8Array() };
  const said = new FrameDecoder(MAX_BYTES);
  const decoder = new TextDecoder();
  let errors = "";
  const wasi = new Wasi({
    files,
    args: ARGS,
    stdin,
    piped: true,
    write: (stream, bytes) => {
      if (stream === 1) for (const message of said.push(bytes.slice())) server.answer(message);
      else {
        const lines = (errors + decoder.decode(bytes, { stream: true })).split("\n");
        errors = lines.pop() as string;
        for (const line of lines) if (line.trim() !== "") console.debug(line);
      }
    },
  });
  const read = wasi.imports["fd_read"] as (...args: number[]) => number;
  wasi.imports["fd_read"] = new jspi.Suspending((...args: number[]) => {
    if (args[0] !== 0 || stdin.rest.length > 0) return read(...args);
    return server.next().then((message) => {
      stdin.rest = encodeFrame(message);
      return read(...args);
    });
  });
  const instance = await WebAssembly.instantiate(module, {
    wasi_snapshot_preview1: wasi.imports as WebAssembly.ModuleImports,
  });
  wasi.attach(instance);
  // It runs until the worker ends: an end of its own is a failure, which the frame reports for an
  // exception thrown from a task and not for a rejection.
  const ended = (error?: unknown) =>
    setTimeout(() => {
      throw error ?? new Error(`clangd ended with status ${wasi.exitCode ?? 0}`);
    });
  jspi.promising(instance.exports["_start"])().then(ended, ended);
});
