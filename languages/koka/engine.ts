/**
 * Koka's compiler, built for WebAssembly (WASI), compiling a program to
 * JavaScript in an in-memory file system, and the running of that
 * JavaScript. Used by the compiler worker (./compiler.ts), the build that
 * precompiles the standard library (./stdlib.ts) and, for the file system,
 * the language server (./lsp.ts).
 *
 * The compiler is Koka's `koka-playground` executable: it reads one module
 * from stdin, compiles it and every module it imports, writes the JavaScript
 * to the build directory, and prints one JSON line (messages.ts reads it).
 * Its log goes to stderr. The file system:
 *
 *   /share/lib/std/...       the standard library's sources
 *   /<module>.kk             modules of the package's own (`--include=/`)
 *   /lib/js-debug/*.kki|mjs  precompiled modules (`--libdir=/lib`): the
 *                            compiler loads one instead of compiling it
 *   /.koka/<version>/js-debug-<hash>/
 *                            the build directory: every module the program
 *                            needs, as an ES module, after a compile
 *
 * A fresh file system and a fresh instance for every compile: the compiler
 * keeps nothing between runs.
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
import { hazardMessages } from "./jsbugs.ts";
import { type Message, parseResult, toMessage, withoutModule } from "./messages.ts";
import { programTimers } from "../timers.ts";

/** The compiler's flags: the file system above, JavaScript, plain messages. */
export const FLAGS = [
  "--sharedir=/share",
  "--libdir=/lib",
  "--target=js",
  "--builddir=/.koka",
  "--include=/share/lib",
  "--include=/",
  "--console=raw",
];

/** Where the program's file is, as the compiler names it in messages. */
export const MAIN_FILE = "/@virtual/main.kk";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** The files of the standard library and the precompiled modules: path to bytes. */
export type Files = Map<string, Uint8Array>;

/** `stdlib.json`: the files as the build wrote them. */
export interface Bundle {
  version: string;
  files: Record<string, string>;
}

export function filesOf(bundle: Bundle): Files {
  return new Map(Object.entries(bundle.files).map(([path, text]) => [path, encoder.encode(text)]));
}

/** A directory tree from a map of paths ("a/b.kk") to contents. */
export function tree(files: Files | Map<string, string>): Map<string, File | Directory> {
  const root = new Map<string, File | Directory>();
  for (const [path, content] of files) {
    const parts = path.split("/").filter(Boolean);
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
    if (name !== undefined)
      dir.set(name, new File(typeof content === "string" ? encoder.encode(content) : content));
  }
  return root;
}

/** Every file under a directory, by its path relative to it. */
function contents(dir: Directory, prefix = "", out = new Map<string, string>()) {
  for (const [name, entry] of dir.contents) {
    const path = prefix ? `${prefix}/${name}` : name;
    if (entry instanceof Directory) contents(entry, path, out);
    else if (entry instanceof File) out.set(path, decoder.decode(entry.data));
  }
  return out;
}

export interface Compiled {
  success: boolean;
  /** The compiler's messages, as it printed them. */
  errors: string[];
  /** Its log. */
  log: string[];
  /** The build directory's files by name. */
  output: Map<string, string>;
}

/**
 * Compile `code` as module `name` (its file is /@virtual/<name>.kk) with
 * the files given.
 */
export function compile(
  module: WebAssembly.Module,
  files: Files,
  name: string,
  code: string,
  flags: string[] = FLAGS,
): Compiled {
  const root = tree(files);
  const stdout: string[] = [];
  const log: string[] = [];
  const wasi = new WASI(
    ["koka", ...flags, name],
    [],
    [
      new OpenFile(new File(encoder.encode(code))),
      ConsoleStdout.lineBuffered((line) => stdout.push(line)),
      ConsoleStdout.lineBuffered((line) => log.push(line)),
      new PreopenDirectory("/", root),
    ],
    { debug: false },
  );
  const instance = new WebAssembly.Instance(module, {
    wasi_snapshot_preview1: wasi.wasiImport as WebAssembly.ModuleImports,
  });
  let crash: unknown;
  try {
    wasi.start(instance);
  } catch (error) {
    // proc_exit throws; anything else is a crash of the compiler.
    if (!(error instanceof WASIProcExit)) crash = error;
  }
  const result = parseResult(stdout.filter((l) => l.startsWith("{")).at(-1) ?? "");
  if (crash) result.errors.push(`the compiler stopped: ${String(crash)}`);
  const output = new Map<string, string>();
  const koka = root.get(".koka");
  if (koka instanceof Directory) {
    for (const [path, text] of contents(koka)) output.set(path.split("/").at(-1) ?? path, text);
  }
  return { ...result, success: result.success && !crash, log, output };
}

/** An import of one generated module in another, as the compiler writes it. */
const IMPORT = /^import \* as (\$[\w$]+) from '\.\/([\w$]+\.mjs)';\s*$/gm;

/**
 * Evaluate the ES module `entry` of `modules` (file name to source) and the
 * modules it imports, each once and afresh, by importing blob: URLs, which
 * the frame's script policy allows: each module's imports are rewritten to
 * the URLs of the modules they name, dependencies first. Node.js (the
 * conformance kit) cannot import a blob: URL, nor `import()` from the script
 * it runs a worker in, so there the modules are written to a temporary
 * directory and imported from it through the main context's loader.
 */
export async function evaluate(modules: Map<string, string>, entry: string): Promise<void> {
  // Under the conformance kit's Node world (the framework's docs/protocol.md §3.1); never in a browser.
  const node = (
    globalThis as { playground?: { node?: { getBuiltinModule: typeof process.getBuiltinModule } } }
  ).playground?.node?.getBuiltinModule;
  const fs = node?.("node:fs");
  const vm = node?.("node:vm");
  const dir = fs?.mkdtempSync(`${node?.("node:os")?.tmpdir() ?? "/tmp"}/koka-`);
  const load = (url: string): Promise<unknown> =>
    vm
      ? (
          vm.runInThisContext("(url) => import(url)", {
            importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
          }) as (url: string) => Promise<unknown>
        )(url)
      : import(/* @vite-ignore */ url);
  const urls = new Map<string, string>();
  const created: string[] = [];
  const urlOf = (text: string, file: string) => {
    if (fs && dir) {
      fs.writeFileSync(`${dir}/${file}`, text);
      return `file://${dir}/${file}`;
    }
    const url = URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
    created.push(url);
    return url;
  };
  const build = (file: string, path: string[]): string => {
    const known = urls.get(file);
    if (known !== undefined) return known;
    if (path.includes(file)) throw new Error(`import cycle: ${[...path, file].join(" -> ")}`);
    const source = modules.get(file);
    if (source === undefined) throw new Error(`missing module ${file}`);
    const text = source.replace(
      IMPORT,
      (_, name: string, dep: string) =>
        `import * as ${name} from ${JSON.stringify(build(dep, [...path, file]))};`,
    );
    const url = urlOf(`${text}\n//# sourceURL=koka:///${file}`, file);
    urls.set(file, url);
    return url;
  };
  try {
    await load(build(entry, []));
  } finally {
    for (const url of created) URL.revokeObjectURL(url);
    if (fs && dir) fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * What a failure of the running JavaScript says. A Koka program's own failures
 * (an unhandled exception, a pattern match failure) are printed by its
 * runtime and never get here; a JavaScript error does, and is a fault of the
 * generated code or of the host's limits, not a result of the program. The
 * JavaScript backend has known bugs (the framework's docs/plan.md D23), so a TypeError or a
 * ReferenceError gets a note that says only that.
 */
export function runtimeFailure(error: unknown): string {
  const text = String(error instanceof Error ? (error.stack ?? error.message) : error);
  const name = (error as { name?: unknown } | null)?.name;
  if (name === "TypeError" || name === "ReferenceError")
    return `${text}\n\nThis error comes from the JavaScript that Koka's compiler generated for the program, not from the program's own logic. Koka's JavaScript backend has known bugs; native Koka compiles to C and may run the program.`;
  if (name === "RangeError" && /call stack/i.test(text))
    return `${text}\n\nThe JavaScript stack is exhausted: the recursion is deeper than the browser's stack allows.`;
  return text;
}

export interface Outcome {
  ok: boolean;
  messages: Message[];
}

/**
 * Compile and run a program. `print` receives what it prints, as it prints
 * it: Koka's console writes through `console.log` in a worker, once per
 * string, newlines included. The run lasts until the program waits for no
 * timer (`std/async`), or `signal` ends it.
 */
export async function run(
  module: WebAssembly.Module,
  files: Files,
  code: string,
  print: (text: string) => void,
  signal: AbortSignal,
): Promise<Outcome> {
  const source = withoutModule(code);
  const compiled = compile(module, files, "main", source);
  const all = compiled.errors.map((m) => toMessage(m, MAIN_FILE));
  // Messages about other files are the standard library's or the package's
  // warnings, which every compile that recompiles them repeats.
  const messages = all.filter((m) => m.line > 0 || m.severity === "error");
  const fail = (message: string): Outcome => {
    messages.push({ line: 0, column: 0, severity: "error", message });
    return { ok: false, messages };
  };
  if (!compiled.success) {
    if (messages.some((m) => m.severity === "error")) return { ok: false, messages };
    return fail(compiled.log.slice(-20).join("\n") || "the compiler gave no answer");
  }
  const modules = new Map([...compiled.output].filter(([f]) => f.endsWith(".mjs")));
  const entry = [...modules.keys()].find((f) => f.endsWith("_at_main.mjs"));
  if (entry === undefined) return fail("the program has no `main' function");

  // Wrong code of the JavaScript backend (./jsbugs.ts): fail rather than run it.
  const hazards = hazardMessages(modules.get("main.mjs") ?? "", source);
  if (hazards.length > 0) {
    messages.push(...hazards);
    return { ok: false, messages };
  }

  // Koka decides where to print by whether `importScripts' exists.
  const scope = globalThis as { importScripts?: unknown; console: Console };
  const hadImportScripts = scope.importScripts !== undefined;
  if (!hadImportScripts) scope.importScripts = () => {};
  const saved = { log: scope.console.log, info: scope.console.info };
  scope.console.log = (...parts: unknown[]) => print(parts.map(String).join(" "));
  scope.console.info = (s: unknown, x: unknown) => print(`${String(s)}${String(x)}\n`);
  const { over, stop, ...timers } = programTimers(signal);
  // Koka takes `setImmediate' where there is one: under Node.js.
  const { setTimeout, clearTimeout, setImmediate } = globalThis;
  Object.assign(globalThis, timers, { setImmediate: undefined });
  try {
    await evaluate(modules, entry);
    await over();
    return { ok: true, messages };
  } catch (error) {
    return fail(runtimeFailure(error));
  } finally {
    stop();
    Object.assign(globalThis, { setTimeout, clearTimeout, setImmediate });
    scope.console.log = saved.log;
    scope.console.info = saved.info;
    if (!hadImportScripts) delete scope.importScripts;
  }
}
