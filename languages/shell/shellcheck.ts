/**
 * ShellCheck, built for WebAssembly (WASI) by GHC's WebAssembly backend
 * (modules/languages/_shell/shellcheck.nix), run once per request: the script on standard
 * input, its findings as JSON on standard output (`-f json1`). An instance starts in
 * milliseconds and keeps nothing.
 */
import {
  ConsoleStdout,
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

/** Checks `text`. Throws when ShellCheck itself fails. */
export function check(module: WebAssembly.Module, text: string): Finding[] {
  const out: Uint8Array[] = [];
  const log: string[] = [];
  const shell = saysShell(text) ? [] : ["--shell=bash"];
  const wasi = new WASI(
    ["shellcheck", "--norc", "--format=json1", ...shell, "-"],
    ["LANG=C.UTF-8"],
    [
      new OpenFile(new File(new TextEncoder().encode(text))),
      new ConsoleStdout((bytes) => out.push(bytes.slice())),
      ConsoleStdout.lineBuffered((line) => log.push(line)),
      new PreopenDirectory("/", new Map()),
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
