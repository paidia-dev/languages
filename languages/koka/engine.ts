/**
 * Koka's compiler, built for WebAssembly (WASI), compiling a program to
 * JavaScript in an in-memory file system, and the running of that
 * JavaScript. Used by the compiler worker (./compiler.ts), the build that
 * precompiles the standard library (./stdlib.ts) and, for the file system,
 * the language server (./lsp.ts).
 *
 * The compiler is Koka's `koka-playground`, built as a reactor that stays
 * (modules/languages/_koka/playground.patch): each call of its export `compile`
 * compiles one module and every module it imports, writes the JavaScript to the
 * build directory, and prints one JSON line (messages.ts reads it). Its log goes
 * to stderr. The file system:
 *
 *   /request/args, source    the command line, an argument a line, and the program
 *   /share/lib/std/...       the standard library's sources
 *   /<module>.kk             modules of the package's own (`--include=/`)
 *   /lib/js-debug/*.kki|mjs  precompiled modules (`--libdir=/lib`): the
 *                            compiler loads one instead of compiling it
 *   /.koka/<version>/js-debug-<hash>/
 *                            the build directory: every module the program
 *                            needs, as an ES module, after a compile
 *
 * Between two compiles it keeps the library's modules that programs imported,
 * in its memory and in the build directory, and nothing of the programs. One
 * that stopped (a trap, an exit) is not used again: the next compile starts
 * another, with a file system of its own.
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
import { type Message, parseResult, SEARCH_PATH, toMessage, withoutModule } from "./messages.ts";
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

/** The program's file, as messages name it. */
export const MAIN_FILE = "main.kk";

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
      dir.set(
        name,
        new (name.endsWith(".kki") ? Precompiled : File)(
          typeof content === "string" ? encoder.encode(content) : content,
        ),
      );
  }
  return root;
}

export interface Compiled {
  success: boolean;
  /** The compiler's messages, as it printed them, each once. */
  errors: string[];
  /** Its log. */
  log: string[];
  /**
   * The build directory's files by name: the program's, and those of every library module that a
   * program of this compiler has imported.
   */
  output: Map<string, Uint8Array>;
}

/**
 * A precompiled module. All other files have no time, so the compiler takes this one for newer than
 * the module's source and than its copy in the build directory, and loads it in place of them.
 */
class Precompiled extends File {
  override stat() {
    // The shim's types leave the times out.
    return Object.assign(super.stat(), { mtim: 1_000_000_000n });
  }
}

/** The compiler's exports. `compile` is `compileRequest` of its Main.hs. */
interface Exports {
  hs_init(argc: number, argv: number): void;
  compile(): void;
}

/** A compiler that stays, with the files given. */
export class Compiler {
  readonly #module: WebAssembly.Module;
  readonly #files: Files;
  #stdout: string[] = [];
  #log: string[] = [];
  #started: { exports: Exports; root: Map<string, File | Directory> } | undefined;

  constructor(module: WebAssembly.Module, files: Files) {
    this.#module = module;
    this.#files = files;
  }

  #start() {
    const root = tree(this.#files);
    const wasi = new WASI(
      ["koka"],
      [],
      [
        new OpenFile(new File([])),
        ConsoleStdout.lineBuffered((line) => this.#stdout.push(line)),
        ConsoleStdout.lineBuffered((line) => this.#log.push(line)),
        new PreopenDirectory("/", root),
      ],
      { debug: false },
    );
    const instance = new WebAssembly.Instance(this.#module, {
      wasi_snapshot_preview1: wasi.wasiImport as WebAssembly.ModuleImports,
    });
    wasi.initialize(instance);
    const exports = instance.exports as unknown as Exports;
    exports.hs_init(0, 0);
    return { exports, root };
  }

  /** Compiles `code` as module `name` (its file is /@virtual/<name>.kk). */
  compile(name: string, code: string, flags: string[] = FLAGS): Compiled {
    this.#stdout = [];
    this.#log = [];
    let crash: unknown;
    let build: Map<string, File | Directory> | undefined;
    try {
      this.#started ??= this.#start();
      const { exports, root } = this.#started;
      root.set(
        "request",
        new Directory(
          new Map([
            ["args", new File(encoder.encode([...flags, name].join("\n")))],
            ["source", new File(encoder.encode(code))],
          ]),
        ),
      );
      exports.compile();
      build = buildDirectory(root);
    } catch (error) {
      crash = error;
      this.#started = undefined;
    }
    const { success, errors } = parseResult(
      this.#stdout.filter((l) => l.startsWith("{")).at(-1) ?? "",
    );
    if (crash)
      errors.push(
        `the compiler stopped: ${crash instanceof WASIProcExit ? `exit code ${crash.code}` : String(crash)}`,
      );
    const output = new Map<string, Uint8Array>();
    for (const [file, entry] of build ?? []) {
      if (!(entry instanceof File)) continue;
      output.set(file, entry.data);
      // The program's own files go, so that the next finds none.
      if (file.startsWith(`${name}.`) || file.startsWith(`${name}_at_main.`)) build?.delete(file);
    }
    return {
      success: success && !crash,
      errors: [...new Set(errors.map(ofProgram))],
      log: this.#log,
      output,
    };
  }
}

/**
 * A message without the package's own places: the directories of the program and the library, and
 * the module that the compiler writes to call `main`.
 */
function ofProgram(message: string): string {
  return message
    .replace(SEARCH_PATH, "")
    .replaceAll("/@virtual/", "")
    .replace(/^main@main\.kk\([^)]*\): /, "")
    .replace(/^type error: identifier main\/main cannot be found$/, NO_MAIN);
}

const NO_MAIN = "the program has no `main` function";

/** The directory of `/.koka` that the compiler builds in: the one that holds files. */
function buildDirectory(root: Map<string, File | Directory>) {
  let dir = root.get(".koka");
  while (dir instanceof Directory) {
    const entries = dir.contents as Map<string, File | Directory>;
    if ([...entries.values()].some((entry) => entry instanceof File)) return entries;
    dir = [...entries.values()][0];
  }
  return undefined;
}

/** The name of a module's files, without their endings: `std_time_utc` of `std/time/utc`. */
export const fileName = (module: string): string =>
  module.replaceAll("-", "_dash_").replaceAll("/", "_");

/** An import of one generated module in another, as the compiler writes it. */
const IMPORT = /^import \* as (\$[\w$]+) from '\.\/([\w$]+\.mjs)';\s*$/gm;

/** A reference that a library module holds, as the compiler writes `val x = ref(…)`. */
const REFERENCE = /^var ([\w$]+) = \{ value: (.*) \};$/gm;

/**
 * What a library module's state is at the start of a program: the text of a function that sets it,
 * for the module's end. The state is its references, and in `std/core/hnd` the handlers in force
 * and the operation under way, which a program that ended within a handler leaves behind.
 */
function afresh(file: string, text: string): string {
  const sets = [...text.matchAll(REFERENCE)].map(([, name, value]) => `${name}.value = ${value};`);
  if (file === "std_core_hnd.mjs") sets.push("_evv = []; _yield = null;");
  return sets.length === 0 ? "" : `export function $afresh() { ${sets.join(" ")} }\n`;
}

/**
 * The modules that a worker evaluates: ES modules, by importing blob: URLs, which the frame's
 * script policy allows. Each module's imports are rewritten to the URLs of the modules they name,
 * dependencies first. A browser keeps every module it has evaluated for as long as the worker
 * lives, so a module of the standard library is evaluated once, and its state set back before each
 * program. The program's own modules are new for each run, and so are those that a site adds
 * (`sources`): where they keep state is not known. Node.js (the conformance kit) cannot import a blob: URL, nor
 * `import()` from the script it runs a worker in, so there the modules are written to a temporary
 * directory and imported from it through the main context's loader.
 */
export class Modules {
  /** The standard library's modules, by file name. */
  readonly #library: ReadonlySet<string>;
  readonly #urls = new Map<string, string>();
  /** What sets the state of each library module evaluated so far, by its URL; those to come. */
  readonly #afresh: (() => void)[] = [];
  #stateful: string[] = [];
  #programs = 0;
  readonly #node = nodeModules();

  constructor(files: Files) {
    this.#library = new Set(
      [...files.keys()].flatMap((path) => {
        const [, module] = /^share\/lib\/(.*)\.kk$/.exec(path) ?? [];
        return module === undefined ? [] : [`${fileName(module)}.mjs`];
      }),
    );
  }

  /** Whether one of `modules` that is not the standard library's calls the external `name`, which has no JavaScript. */
  lacks(modules: Map<string, Uint8Array>, name: string): boolean {
    const call = `kk_unsupported_external("${name}")`;
    return [...modules].some(
      ([file, source]) =>
        file.endsWith(".mjs") && !this.#library.has(file) && decoder.decode(source).includes(call),
    );
  }

  /** Evaluates the module `entry` of `modules` (file name to source) and what it imports. */
  async evaluate(modules: Map<string, Uint8Array>, entry: string): Promise<void> {
    const load =
      this.#node?.load ??
      ((url: string) => import(/* @vite-ignore */ url) as Promise<Record<string, unknown>>);
    for (const set of this.#afresh) set();
    const program = ++this.#programs;
    const own = new Map<string, string>();
    const build = (file: string, path: string[]): string => {
      const urls = this.#library.has(file) ? this.#urls : own;
      const known = urls.get(file);
      if (known !== undefined) return known;
      if (path.includes(file)) throw new Error(`import cycle: ${[...path, file].join(" -> ")}`);
      const source = modules.get(file);
      if (source === undefined) throw new Error(`missing module ${file}`);
      const code = decoder.decode(source);
      const text = code.replace(
        IMPORT,
        (_, name: string, dep: string) =>
          `import * as ${name} from ${JSON.stringify(build(dep, [...path, file]))};`,
      );
      const set = urls === this.#urls ? afresh(file, code) : "";
      const whole = `${text}\n${set}//# sourceURL=koka:///${file}`;
      const url =
        this.#node?.write(urls === own ? `${program}-${file}` : file, whole) ??
        URL.createObjectURL(new Blob([whole], { type: "text/javascript" }));
      urls.set(file, url);
      if (set !== "") this.#stateful.push(url);
      return url;
    };
    try {
      await load(build(entry, []));
    } finally {
      for (const url of own.values()) {
        if (this.#node) this.#node.remove(url);
        else URL.revokeObjectURL(url);
      }
      // Evaluated by now, unless the program's modules did not load.
      const stateful = this.#stateful;
      this.#stateful = [];
      for (const url of stateful) this.#afresh.push((await load(url))["$afresh"] as () => void);
    }
  }
}

/** Under the conformance kit's Node world (the framework's docs/protocol.md §3.1), modules as files. */
function nodeModules() {
  const node = (
    globalThis as { playground?: { node?: { getBuiltinModule: typeof process.getBuiltinModule } } }
  ).playground?.node?.getBuiltinModule;
  if (node === undefined) return undefined;
  const fs = node("node:fs");
  const vm = node("node:vm");
  const dir = fs.mkdtempSync(`${node("node:os").tmpdir()}/koka-`);
  node("node:process").once("exit", () => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return {
    write(file: string, text: string): string {
      fs.writeFileSync(`${dir}/${file}`, text);
      return `file://${dir}/${file}`;
    },
    remove(url: string): void {
      fs.rmSync(url.slice("file://".length), { force: true });
    },
    load: vm.runInThisContext("(url) => import(url)", {
      importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
    }) as (url: string) => Promise<Record<string, unknown>>,
  };
}

/** The sentence for an operation that the JavaScript backend lacks, by the runtime's words. */
const UNSUPPORTED = /^unsupported external: (.*)$/;

/**
 * What a failure of the running JavaScript says, without the generated files. A Koka program's own
 * failures (an unhandled exception, a pattern match failure) are printed by its runtime and never
 * get here; a JavaScript error does: an assertion, an operation the backend lacks, a fault of the
 * generated code, or the host's limits. The JavaScript backend has known bugs (the framework's
 * docs/plan.md D23), so a TypeError or a ReferenceError gets a note that says only that.
 * `own` tells whether an external without JavaScript is one of the reader's or the site's modules.
 */
function runtimeFailure(error: unknown, own: (external: string) => boolean): string {
  if (!(error instanceof Error) && !(error as { message?: unknown } | null)?.message)
    return String(error);
  const { name, message } = error as Error;
  const lacks = UNSUPPORTED.exec(message)?.[1];
  if (lacks !== undefined && own(lacks))
    return `\`${lacks}\` cannot run here: its \`extern\` declaration has no \`js\` line.`;
  if (lacks !== undefined)
    return `Koka's JavaScript backend has no \`${lacks}\`: a playground has no files, processes or threads.`;
  if (/call stack|too much recursion/i.test(message))
    return "The stack is exhausted: the recursion is deeper than the browser allows.";
  if (name === "TypeError" || name === "ReferenceError")
    return `${name}: ${message}\n\nThis error comes from the JavaScript that Koka's compiler generated for the program, not from the program's own logic. Koka's JavaScript backend has known bugs; native Koka compiles to C and may run the program.`;
  return message;
}

export interface Outcome {
  ok: boolean;
  messages: Message[];
}

/**
 * Compile and run a program. `print` receives what it prints, as it prints it: Koka's console
 * writes a string through `console.log`, line ends included, and its `trace` a line through
 * `console.error` or `console.info` (modules/languages/_koka/library.patch). The run lasts until
 * the program waits for no timer (`std/async`), or `signal` ends it.
 */
export async function run(
  compiler: Compiler,
  evaluated: Modules,
  code: string,
  print: (stream: "stdout" | "stderr", text: string) => void,
  signal: AbortSignal,
): Promise<Outcome> {
  const source = withoutModule(code);
  const compiled = compiler.compile("main", source);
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
  const modules = compiled.output;
  const entry = "main_at_main.mjs";
  if (!modules.has(entry)) return fail(NO_MAIN);

  // Wrong code of the JavaScript backend (./jsbugs.ts): fail rather than run it.
  const hazards = hazardMessages(decoder.decode(modules.get("main.mjs")), source);
  if (hazards.length > 0) {
    messages.push(...hazards);
    return { ok: false, messages };
  }

  // Koka decides where to print by whether `importScripts' exists.
  const scope = globalThis as { importScripts?: unknown; console: Console };
  const hadImportScripts = scope.importScripts !== undefined;
  if (!hadImportScripts) scope.importScripts = () => {};
  const { log, info, error } = scope.console;
  let last = "";
  Object.assign(scope.console, {
    log: (text: unknown) => {
      last = String(text);
      print("stdout", last);
    },
    info: (text: unknown, value: unknown) => print("stderr", `${String(text)}${String(value)}\n`),
    error: (text: unknown) => print("stderr", `${String(text)}\n`),
  });
  const { over, stop, ...timers } = programTimers(signal);
  // Koka takes `setImmediate' where there is one: under Node.js.
  const { setTimeout, clearTimeout, setImmediate } = globalThis;
  Object.assign(globalThis, timers, { setImmediate: undefined });
  try {
    await evaluated.evaluate(modules, entry);
    await over();
    // The last words of a program that a value matched no pattern of.
    const [, line, column, message] = UNMATCHED.exec(last) ?? [];
    if (message !== undefined)
      messages.push({ line: Number(line), column: Number(column), severity: "error", message });
    return { ok: true, messages };
  } catch (failure) {
    const message = runtimeFailure(failure, (external) => evaluated.lacks(modules, external));
    print("stderr", `${message}\n`);
    // An assertion names its line.
    const line = MAIN_LINE.exec(message)?.[1];
    if (line !== undefined)
      messages.push({ line: Number(line), column: 0, severity: "error", message });
    return { ok: false, messages };
  } finally {
    stop();
    Object.assign(globalThis, { setTimeout, clearTimeout, setImmediate });
    Object.assign(scope.console, { log, info, error });
    if (!hadImportScripts) delete scope.importScripts;
  }
}

/** Where a message of the runtime names a line of the program: `main.kk(4)`. */
const MAIN_LINE = /(?<![\w-])main\.kk\((\d+)\)/;

/** The exception of a value that no pattern matches, as the library prints one that nothing handles. */
const UNMATCHED = /^uncaught exception: main\((\d+), (\d+)\): (.*: pattern match failure)\s*$/;
