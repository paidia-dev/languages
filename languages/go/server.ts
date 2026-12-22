/**
 * gopls, Go's own language server, built for Go's js port (modules/languages/go.nix) and run as
 * `gopls serve` in this thread (./process.ts), as an endpoint of whole LSP messages. Its files are
 * the standard library's sources, those of the modules a site added, and one empty module,
 * `/play`; the documents it has from its client. Where it runs the `go` command it calls
 * `goCommand` on the global scope instead (./go-command.ts; the patch
 * modules/languages/_go/gopls.patch).
 */
import { encodeFrame, FrameDecoder } from "@paidia/protocol";
import type { Endpoint } from "@paidia/worker";
import type { Files } from "./files.ts";
import { GOROOT, goCommand, LIBRARY, type ListedPackage, WORKSPACE } from "./go-command.ts";
import { CACHED, LISTED } from "./library.ts";
import { run } from "./process.ts";

/** The largest message the server may send: the host's own cap. */
const MAX_BYTES = 16 * 1024 * 1024;
/** How much of its standard error is kept, for the error it ends with, in characters. */
const KEPT = 16 * 1024;

/** Where it keeps what it computed of each package, by the hash of what that came from. */
export const CACHE = "/cache";

/** Go's own sources, packed by ./pack.ts, as the files of a server. */
export function install(files: Files, sources: Iterable<[path: string, bytes: Uint8Array]>): void {
  for (const [path, bytes] of sources) files.write(LIBRARY + path, bytes);
}

/** What the server computed of them, or of a site's module, as files of its cache. */
export function installCache(files: Files, cache: Iterable<[path: string, bytes: Uint8Array]>) {
  for (const [path, bytes] of cache) files.write(`${CACHE}/${path}`, bytes);
}

/** A site's module, packed by ./libraries.ts: its packages, for `startServer`. */
export function installModule(files: Files, packed: Map<string, Uint8Array>): ListedPackage[] {
  const entries = [...packed].filter(([path]) => path !== LISTED);
  for (const [path, bytes] of entries) if (path.startsWith("/")) files.write(path, bytes);
  installCache(
    files,
    entries.flatMap(([path, bytes]) =>
      path.startsWith(CACHED) ? [[path.slice(CACHED.length), bytes]] : [],
    ),
  );
  return JSON.parse(new TextDecoder().decode(packed.get(LISTED))) as ListedPackage[];
}

/**
 * Starts the server on `files`; `ended` says why it stopped, which it does not do by itself.
 * `added` are the packages of the site's modules, and `there` names them for the reader.
 */
export function startServer(
  module: WebAssembly.Module,
  files: Files,
  version: string,
  added: readonly ListedPackage[] = [],
  there = "",
): Endpoint & { ended: Promise<string> } {
  files.write(`${WORKSPACE}/go.mod`, `module play\n\ngo ${version}\n`);
  files.makeDirectory("/tmp");
  const own = JSON.parse(files.readText(LIBRARY + LISTED) ?? "[]") as ListedPackage[];
  const answer = goCommand(files, [...own, ...added], version, there);
  Object.assign(globalThis, { goCommand: (argv: string) => answer(JSON.parse(argv) as string[]) });

  let deliver: (message: string) => void = () => {};
  let input = new Uint8Array(0);
  let wake: () => void = () => {};
  const decoder = new FrameDecoder(MAX_BYTES);
  const text = new TextDecoder();
  let errors = "";
  const ended = run({
    module,
    argv: ["gopls", "serve"],
    env: {
      HOME: "/home",
      TMPDIR: "/tmp",
      GOPLSCACHE: CACHE,
      PATH: `${GOROOT}/bin`,
      // It collects once its memory is 30 % more than what it keeps, not 100 %: a WebAssembly memory
      // never shrinks.
      GOGC: "30",
    },
    files,
    cwd: WORKSPACE,
    stdio: {
      read: async (max) => {
        if (input.length === 0)
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
        const bytes = input.subarray(0, max);
        input = input.subarray(bytes.length);
        return bytes;
      },
      write: (stream, bytes) => {
        if (stream === 2) errors = (errors + text.decode(bytes, { stream: true })).slice(-KEPT);
        else for (const message of decoder.push(bytes)) deliver(message);
      },
    },
    alone: false,
  }).then(({ code }) => `gopls ended with exit code ${code}: ${errors}`, String);

  return {
    ended,
    post: (message) => {
      const frame = encodeFrame(message);
      const next = new Uint8Array(input.length + frame.length);
      next.set(input);
      next.set(frame, input.length);
      input = next;
      wake();
    },
    listen: (handler) => {
      deliver = handler;
    },
  };
}
