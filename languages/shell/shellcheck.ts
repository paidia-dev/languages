/**
 * ShellCheck, built for WebAssembly (WASI) by GHC's WebAssembly backend
 * (modules/languages/_shell/shellcheck.nix), run once per request: the script on standard
 * input, its findings as JSON on standard output (`-f json1`). An instance starts in
 * milliseconds and keeps nothing. The files beside the code are in its directory, and it follows
 * the script into those that it sources.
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
import { type Finding, findings } from "./findings.ts";

/** Whether the script says itself which shell it is for; ShellCheck then follows it. */
const saysShell = (text: string) =>
  text.startsWith("#!") || /^\s*#\s*shellcheck\s.*\bshell=/m.test(text);

interface Named {
  name: string;
  text: string;
}

/** The files as a directory's contents; a name may lead through directories. */
function contents(files: readonly Named[]): Map<string, File | Directory> {
  const top = new Map<string, File | Directory>();
  for (const { name, text } of files) {
    const path = name.split("/");
    const last = path.pop() as string;
    let at = top;
    for (const part of path) {
      const known = at.get(part);
      const next = known instanceof Directory ? known : new Directory(new Map());
      at.set(part, next);
      at = next.contents as typeof top;
    }
    at.set(last, new File(new TextEncoder().encode(text)));
  }
  return top;
}

/** Checks `text`, which has `files` beside it. Throws when ShellCheck itself fails. */
export function check(
  module: WebAssembly.Module,
  text: string,
  files: readonly Named[] = [],
): Finding[] {
  const out: Uint8Array[] = [];
  const log: string[] = [];
  const shell = saysShell(text) ? [] : ["--shell=bash"];
  const wasi = new WASI(
    ["shellcheck", "--norc", "--external-sources", "--format=json1", ...shell, "-"],
    ["LANG=C.UTF-8"],
    [
      new OpenFile(new File(new TextEncoder().encode(text))),
      new ConsoleStdout((bytes) => out.push(bytes.slice())),
      ConsoleStdout.lineBuffered((line) => log.push(line)),
      new PreopenDirectory("/", contents(files)),
    ],
    { debug: false },
  );
  const instance = new WebAssembly.Instance(module, {
    wasi_snapshot_preview1: wasi.wasiImport as WebAssembly.ModuleImports,
  });
  try {
    wasi.start(instance);
  } catch (error) {
    // Its exit status is 1 when it found something.
    if (!(error instanceof WASIProcExit) || error.code > 1)
      throw new Error(`ShellCheck failed: ${log.join("\n") || String(error)}`);
  }
  const decoder = new TextDecoder();
  const json = out.map((bytes) => decoder.decode(bytes, { stream: true })).join("");
  return findings(text, json);
}
