/**
 * Starts SWI-Prolog, built to WebAssembly by its own Emscripten build
 * (modules/languages/_prolog/swipl.nix: `swipl-web.js` with SWI-Prolog's
 * JavaScript interface, `.wasm` and `.data`: the system's image and libraries),
 * from the package's own files, and drives it through `runner.pl`. Shared by the
 * two workers (`lsp.ts`, `run.ts`) and by the build of a site's libraries
 * (`libraries.ts`).
 *
 * Each use starts a fresh instance, as the protocol asks of a run: the
 * WebAssembly module is compiled once per worker, and an instance costs
 * about 50 ms. Nothing blocks and nothing needs threads: Prolog runs
 * synchronously inside one call, so a run that never ends is the host's
 * timeout, which restarts the worker (the framework's docs/protocol.md §4.4). Standard
 * output and error, and the report of a page's tests, are devices of the
 * instance's file system, read by the worker as they are written.
 */
import { watchInput } from "../ended.ts";

/** Emscripten's module, as much of it as is used. */
interface SwiplModule {
  FS: {
    mkdir(path: string): void;
    mkdirTree(path: string): void;
    readFile(path: string): Uint8Array;
    writeFile(path: string, data: string | Uint8Array): void;
    registerDevice(dev: number, ops: DeviceOps): void;
    makedev(major: number, minor: number): number;
    mkdev(path: string, dev: number): void;
  };
  prolog: {
    query(goal: string, bindings?: Record<string, unknown>): { once(): unknown };
  };
}

interface DeviceOps {
  open(): void;
  close(): void;
  write(stream: unknown, buffer: Uint8Array, offset: number, length: number): number;
}

type Factory = (options: Record<string, unknown>) => Promise<SwiplModule>;

export type Stream = "stdout" | "stderr";

/** Where an instance's output goes. */
export interface Sink {
  write(stream: Stream, text: string): void;
  /** What runner.pl's `tests` reports. */
  report?(text: string): void;
}

/** The program called `halt`: its status. */
export class Halted extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`halt(${status})`);
    this.status = status;
  }
}

export interface Instance {
  /** Calls `pg_playground:<predicate>(…inputs, Json)` and parses Json. */
  call(predicate: string, ...inputs: unknown[]): unknown;
  /** Output that Prolog buffers, written out. */
  flush(): void;
  /** A file of the instance's. */
  read(path: string): Uint8Array;
}

/** The site's libraries (docs/plan.md L61). */
export interface SiteLibraries {
  /** Their compiled files by the path under `SITE`: `mine/a.qlf` is `library(mine/a)`. */
  files: ReadonlyMap<string, Uint8Array>;
  /** What there is to import, for the message about a library that is not there. */
  available: string;
}
/** Where they are: a directory of `file_search_path/2`'s `library`. */
export const SITE = "/site";

let compiled: Promise<{
  factory: Factory;
  module: WebAssembly.Module;
  image: ArrayBuffer;
  runner: string;
  site: SiteLibraries;
}>;

/**
 * Loads the runtime's files, once; `runner` is the text of runner.pl. Hold the worker's readiness
 * on it.
 */
export function boot(
  runner: string,
  libraries: Promise<SiteLibraries> = Promise.resolve({ files: new Map(), available: "" }),
): Promise<void> {
  compiled ??= (async () => {
    // The kit's world has no WorkerGlobalScope, by which Emscripten knows a worker.
    const scope = globalThis as unknown as Record<string, unknown>;
    scope["WorkerGlobalScope"] ??= function WorkerGlobalScope() {};
    (globalThis as unknown as { importScripts(path: string): void }).importScripts("swipl-web.js");
    const [module, image, site] = await Promise.all([
      fetch("swipl-web.wasm")
        .then((r) => r.arrayBuffer())
        .then((bytes) => WebAssembly.compile(bytes)),
      fetch("swipl-web.data").then((r) => r.arrayBuffer()),
      libraries,
    ]);
    return { factory: scope["SWIPL"] as Factory, module, image, runner, site };
  })();
  return compiled.then(() => {});
}

/**
 * A fresh Prolog with `files` (path to text, or to bytes) in its file system. `input` is what the
 * reader gave a run: `stdin` is the text `user_input` reads, `argv` the arguments after
 * `swipl` in the flag `argv`; `atEnd` hears of a read that finds the text at its end.
 */
export async function fresh(
  files: Record<string, string | Uint8Array>,
  sink: Sink,
  input: { stdin?: string | undefined; argv?: string[] | undefined; atEnd?(): void } = {},
): Promise<Instance> {
  const { factory, module, image, runner, site } = await compiled;
  const module_ = await factory({
    instantiateWasm: (imports: WebAssembly.Imports, success: (i: WebAssembly.Instance) => void) => {
      void WebAssembly.instantiate(module, imports).then((instance) => success(instance));
      return {};
    },
    // The system image, instead of a request for it.
    getPreloadedPackage: () => image,
    // Output of the runtime itself, before the devices exist.
    print: (text: string) => sink.write("stdout", `${text}\n`),
    printErr: (text: string) => sink.write("stderr", `${text}\n`),
    arguments: ["-q"],
  });

  const device = (write: (text: string) => void): DeviceOps => {
    const decoder = new TextDecoder();
    return {
      open() {},
      close() {},
      write(_stream, buffer, offset, length) {
        write(decoder.decode(buffer.subarray(offset, offset + length), { stream: true }));
        return length;
      },
    };
  };
  const { FS } = module_;
  const devices = {
    pgout: device((text) => sink.write("stdout", text)),
    pgerr: device((text) => sink.write("stderr", text)),
    pgtests: device((text) => sink.report?.(text)),
  };
  Object.entries(devices).forEach(([name, ops], i) => {
    const dev = FS.makedev(64 + i, 0);
    FS.registerDevice(dev, ops);
    FS.mkdev(`/dev/${name}`, dev);
  });
  FS.mkdir("/work");
  FS.writeFile("/runner.pl", runner);
  const place = (path: string, data: string | Uint8Array) => {
    FS.mkdirTree(path.slice(0, path.lastIndexOf("/")) || "/");
    FS.writeFile(path, data);
  };
  for (const [path, bytes] of site.files) place(`${SITE}/${path}`, bytes);
  FS.writeFile("/work/stdin", input.stdin ?? "");
  // `open` reads it too, for a byte order mark.
  let isOpen = false;
  watchInput(FS, "/work/stdin", () => {
    if (isOpen) input.atEnd?.();
  });
  // Line ends are `\n`, as `splitLines` and the offsets of `runner.pl` count them.
  for (const [path, data] of Object.entries(files))
    place(path, typeof data === "string" ? data.replace(/\r\n?/g, "\n") : data);

  const run = (goal: string, bindings?: Record<string, unknown>): unknown => {
    try {
      return module_.prolog.query(goal, bindings).once();
    } catch (error) {
      // `halt/0,1` ends the runtime: "Program terminated with exit(N)".
      const status = /exit\((\d+)\)/.exec(String((error as Error)?.message ?? error));
      if (status) throw new Halted(Number(status[1]) & 0xff);
      throw error;
    }
  };
  run("consult('/runner.pl')");
  run("pg_playground:setup");
  isOpen = true;
  if (site.available !== "") run(`pg_playground:site('${SITE}', ${atom(site.available)})`);
  run(`set_prolog_flag(argv, [swipl${(input.argv ?? []).map((a) => `, ${atom(a)}`).join("")}])`);

  return {
    flush: () => void run("pg_playground:flush"),
    read: (path) => FS.readFile(path),
    call(predicate, ...inputs) {
      const names = inputs.map((_, i) => `I${i}`);
      const bindings = Object.fromEntries(inputs.map((value, i) => [`I${i}`, value]));
      const answer = run(
        `pg_playground:${predicate}(${[...names, "Json"].join(", ")})`,
        bindings,
      ) as { Json?: string; error?: boolean; message?: string } | undefined;
      if (answer?.error) throw new Error(`${predicate}: ${answer.message ?? "failed"}`);
      return answer?.Json === undefined ? undefined : JSON.parse(answer.Json);
    },
  };
}

/** `text` as a quoted Prolog atom. */
function atom(text: string): string {
  let quoted = "'";
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (char === "\\" || char === "'") quoted += `\\${char}`;
    else if (code < 32 || code === 127) quoted += `\\x${code.toString(16)}\\`;
    else quoted += char;
  }
  return `${quoted}'`;
}
