/**
 * Agda, built for WebAssembly (WASI) by GHC's WebAssembly backend
 * (modules/languages/_agda/wasm.nix), run once per request in an in-memory
 * file system. Used by the two workers (./check.ts, ./lsp.ts) and by the
 * build that precompiles the standard library (./stdlib.ts).
 *
 * Why once per request. Agda's interactive mode reads commands from stdin and
 * blocks on it, which needs a thread that waits on a shared buffer, so
 * SharedArrayBuffer, which a sandboxed frame cannot have (the framework's docs/plan.md D7).
 * Here every command is written to stdin before the program starts, so the
 * program reads to the end of its input and exits: a fresh instance loads the
 * document and answers the commands after it, then is dropped. An instance
 * starts in a fraction of a second, so no state needs to stay.
 *
 * The file system:
 *
 *   /home/playground/playground.agda-lib   the project: its root, so that
 *                                          Agda's search for a project file
 *                                          ends here instead of walking up
 *                                          past the root, which WASI refuses
 *   /home/playground/<Module/Path>.agda    the document
 *   /std/...                               the standard library: sources and
 *                                          their interfaces (stdlib.bin)
 *   /share                                 Agda's data directory: Agda writes
 *                                          its built-in modules here on start
 */
import {
  ConsoleStdout,
  Directory,
  File,
  OpenFile,
  PreopenDirectory,
  WASI,
  WASIProcExit,
} from "@bjorn3/browser_wasi_shim";
import { documentPath, HOME } from "./commands.ts";
import { parseResponses, type Response } from "./messages.ts";

export const STD = "/std";

/** Files by path, without a leading slash. */
export type Files = Map<string, Uint8Array>;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * The standard-library archive (`stdlib.bin`): a 4-byte big-endian length,
 * that many bytes of JSON `[[path, size], ...]`, then every file's bytes in
 * that order.
 */
export function packFiles(files: Files): Uint8Array {
  const entries = [...files].sort(([a], [b]) => (a < b ? -1 : 1));
  const header = encoder.encode(JSON.stringify(entries.map(([path, data]) => [path, data.length])));
  const total = entries.reduce((n, [, data]) => n + data.length, 0);
  const out = new Uint8Array(4 + header.length + total);
  new DataView(out.buffer).setUint32(0, header.length);
  out.set(header, 4);
  let at = 4 + header.length;
  for (const [, data] of entries) {
    out.set(data, at);
    at += data.length;
  }
  return out;
}

export function unpackFiles(archive: Uint8Array): Files {
  const length = new DataView(archive.buffer, archive.byteOffset).getUint32(0);
  const index = JSON.parse(decoder.decode(archive.subarray(4, 4 + length))) as [string, number][];
  const files: Files = new Map();
  let at = 4 + length;
  for (const [path, size] of index) {
    files.set(path, archive.subarray(at, at + size));
    at += size;
  }
  return files;
}

/** A directory tree from a map of paths ("a/b.agda") to contents, under `prefix`. */
function tree(files: Files, prefix: string): Map<string, File | Directory> {
  const root = new Map<string, File | Directory>();
  for (const [path, content] of files) {
    const parts = `${prefix}/${path}`.split("/").filter(Boolean);
    let dir = root;
    for (const part of parts.slice(0, -1)) {
      let next = dir.get(part);
      if (!(next instanceof Directory)) {
        next = new Directory(new Map());
        dir.set(part, next);
      }
      dir = next.contents as Map<string, File | Directory>;
    }
    const name = parts.at(-1);
    if (name !== undefined) dir.set(name, new File(content));
  }
  return root;
}

/** Every file under a directory, by its path relative to it. */
export function filesUnder(dir: Directory, prefix = "", out: Files = new Map()): Files {
  for (const [name, entry] of dir.contents) {
    const path = prefix ? `${prefix}/${name}` : name;
    if (entry instanceof Directory) filesUnder(entry, path, out);
    else if (entry instanceof File) out.set(path, entry.data);
  }
  return out;
}

export interface Run {
  /** The document's path, as Agda names it. */
  file: string;
  module: string;
  /** One response per command. */
  responses: Response[];
  /** The program's error stream, and a crash, if there was one. */
  log: string[];
  crash?: string;
  /** The file system as the run left it (the build reads the interfaces Agda wrote). */
  root: Map<string, File | Directory>;
}

/**
 * Load `text` and answer `commands(file)` after it. `std` holds the standard
 * library, or is empty. The first command is expected to be the load.
 */
export function runAgda(
  module: WebAssembly.Module,
  std: Files,
  text: string,
  make: (file: string) => string[],
): Run {
  const doc = documentPath(text);
  const project = encoder.encode("name: playground\ninclude: .\n");
  const home = tree(
    new Map([
      ["playground.agda-lib", project],
      [doc.path.slice(HOME.length + 1), encoder.encode(text)],
    ]),
    HOME,
  );
  const root = new Map<string, File | Directory>([...home, ...tree(std, STD)]);
  root.set("share", new Directory(new Map()));

  const stdout: string[] = [];
  const log: string[] = [];
  const input = `${make(doc.path).join("\n")}\n`;
  const wasi = new WASI(
    [
      "agda",
      "--interaction-json",
      ...(std.size > 0 ? [`-i${STD}/src`] : []),
      "+RTS",
      "-V1",
      "-RTS",
    ],
    ["Agda_datadir=/share", `HOME=${HOME}`, `PWD=${HOME}`],
    [
      new OpenFile(new File(encoder.encode(input))),
      ConsoleStdout.lineBuffered((line) => stdout.push(line)),
      ConsoleStdout.lineBuffered((line) => log.push(line)),
      new PreopenDirectory("/", root),
    ],
    { debug: false },
  );
  const instance = new WebAssembly.Instance(module, {
    wasi_snapshot_preview1: wasi.wasiImport as WebAssembly.ModuleImports,
  });
  const run: Run = { file: doc.path, module: doc.module, responses: [], log, root };
  try {
    wasi.start(instance);
  } catch (error) {
    // proc_exit throws; anything else is a trap of the program.
    if (!(error instanceof WASIProcExit)) run.crash = String(error);
  }
  run.responses = parseResponses(stdout, doc.path);
  return run;
}
