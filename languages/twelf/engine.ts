/**
 * Twelf, built for WebAssembly by MLton (sml/paidia.sml says what it exports). Used by the two
 * workers (./check.ts, ./lsp.ts).
 *
 * Twelf keeps its signature in global tables, so each check gets an instance of its own, which takes
 * some milliseconds to start: nothing of a check is left for the next, also after an error, a full
 * memory or a stop.
 */
import { ConsoleStdout, File, OpenFile, WASI } from "@bjorn3/browser_wasi_shim";
import { reason } from "./messages.ts";

export async function loadTwelf(): Promise<WebAssembly.Module> {
  try {
    return await WebAssembly.compileStreaming(fetch("twelf.wasm"));
  } catch {
    // Served with another type than application/wasm: compile the bytes.
    return WebAssembly.compile(await (await fetch("twelf.wasm")).arrayBuffer());
  }
}

/** How a check ended: at the end of the text, at an error, or with Twelf itself stopped. */
export type End = { status: "ok" | "error" } | { stopped: string };

interface Exports {
  memory: WebAssembly.Memory;
  twelf_open(argc: number, argv: number): void;
  allocate(size: number): number;
  check(): number;
  outline(): number;
}

/** A text's bytes from line `first` on, the ones before it blank, so each byte keeps its place. */
function from(bytes: Uint8Array, first: number): [before: Uint8Array, rest: Uint8Array] {
  let at = 0;
  for (let line = 0; line < first; line++) at = bytes.indexOf(10, at) + 1;
  return [bytes.subarray(0, at), bytes.map((byte, i) => (i < at && byte !== 10 ? 32 : byte))];
}

/**
 * Gives Twelf a text: `check` runs all of it, `outline` checks it for the editor. `said` gets each
 * message as Twelf hands it over, or each entry of the outline. The `hidden` lines before the
 * reader's code are a text of their own, checked first, and `said` hears which messages are theirs.
 */
export async function run(
  module: WebAssembly.Module,
  what: "check" | "outline",
  text: string,
  said: (message: string, hidden: boolean) => void,
  hidden = 0,
): Promise<End> {
  const decoder = new TextDecoder();
  let pending = "";
  let before = false;
  let raised = "";
  const hear = (message: string) => {
    // Only an exception of Twelf's own code, which ends it.
    const exception = /^Unrecognized exception (\S+)/.exec(message)?.[1];
    if (exception) raised = `it raised the exception ${exception}, an error of its own`;
    else said(message, before);
  };
  let stderr = "";
  // Each message begins with a byte 2 (sml/paidia.sml); the last is whole when the check ends.
  const stdout = (bytes: Uint8Array) => {
    pending += decoder.decode(bytes, { stream: true });
    const parts = pending.split("\x02");
    pending = parts.pop() ?? "";
    for (const part of parts) if (part) hear(part);
  };
  const wasi = new WASI(
    ["twelf"],
    [],
    [
      new OpenFile(new File([])),
      new ConsoleStdout(stdout),
      new ConsoleStdout((bytes) => {
        if (stderr.length < 2000) stderr += new TextDecoder().decode(bytes);
      }),
    ],
    { debug: false },
  );
  const last = () => {
    if (pending) hear(pending);
    pending = "";
  };
  try {
    const instance = await WebAssembly.instantiate(module, {
      wasi_snapshot_preview1: wasi.wasiImport as WebAssembly.ModuleImports,
    });
    wasi.initialize(instance);
    const twelf = instance.exports as unknown as Exports;
    twelf.twelf_open(0, 0);
    const load = (bytes: Uint8Array) => {
      const at = twelf.allocate(bytes.length);
      new Uint8Array(twelf.memory.buffer, at, bytes.length).set(bytes);
      const code = twelf[what]();
      last();
      return code === 0 ? "ok" : "error";
    };
    const [first, rest] = from(new TextEncoder().encode(text), hidden);
    before = hidden > 0;
    if (before && load(first) === "error") return { status: "error" };
    before = false;
    return { status: load(rest) };
  } catch (error) {
    last();
    return { stopped: raised || reason(error, stderr) };
  }
}
