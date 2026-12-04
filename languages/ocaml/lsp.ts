/**
 * The language server's loader, the entry of the `lsp` worker (OCaml and
 * OxCaml). Merlin, compiled by js_of_ocaml, is `merlin.js`; the interfaces it
 * reads are the packs `cmis/*.bin` (lsp/pack.ts). This puts them into
 * js_of_ocaml's pseudo file system, under /static/cmis, then loads Merlin,
 * which listens for messages as its script runs. `playground.starting` holds
 * the worker's readiness until then; messages that arrive before are kept.
 *
 * js_of_ocaml reads `globalThis.jsoo_fs_tmp` as its runtime starts: a list of
 * `{ name, content }`, content a string of bytes (js_of_ocaml 6.x).
 */
import { byteString, unpack } from "./lsp/pack.ts";

const scope = globalThis as unknown as {
  playground: {
    files: readonly string[];
    starting(promise: PromiseLike<unknown>): void;
  };
  importScripts(...urls: string[]): void;
  jsoo_fs_tmp?: { name: string; content: string }[];
};

async function load(): Promise<void> {
  const packs = scope.playground.files.filter((f) => /^cmis\/.*\.bin$/.test(f)).sort();
  const files: { name: string; content: string }[] = [];
  for (const path of packs) {
    const bytes = new Uint8Array(await (await fetch(path)).arrayBuffer());
    for (const { name, data } of unpack(bytes)) {
      files.push({ name: `/static/cmis/${name}`, content: byteString(data) });
    }
  }
  scope.jsoo_fs_tmp = files;
  scope.importScripts("merlin.js");
}

scope.playground.starting(load());
