/**
 * clang and lld in the browser: one WebAssembly program (`llvm.wasm`, LLVM's own multicall
 * `llvm-driver`, modules/languages/_cc/toolchain.nix) over a file system in memory that holds the
 * headers and libraries of the WASI SDK.
 *
 * clang's driver starts a process for each step; a WebAssembly program has none to start. So the
 * driver only says what it would run (`-###`), and each command runs here, one instance each.
 *
 * C++'s headers take seconds to read. The text's head of `#include`s is precompiled the first
 * time (`-emit-pch`), and read back while it is one of the last few: a check, a completion or a run
 * then reads the reader's own lines only. The standard library's modules (`import std;`) take several
 * times as long: they are compiled when the package is built (./modules.ts), and loaded when a
 * text first imports them.
 */
import { type LanguageId, MAIN, type Source, splitHead } from "./source.ts";
import { untar } from "./tar.ts";
import { Files, STACK_FULL, Wasi } from "./wasi.ts";

/**
 * How deep a C++ template may use itself, and a `constexpr` function call itself. clang allows 1024
 * and 512, more than a browser's stack holds: with these, a template without its base case is an
 * error at its place, the same one in the editor and in a run.
 */
const DEPTH = ["-ftemplate-depth=256", "-fconstexpr-depth=256"];
/**
 * The same for a second look at what ended clang: one that has just started has slower code, whose
 * frames are larger, and may not reach 256.
 */
const SAFE_DEPTH = ["-ftemplate-depth=100", "-fconstexpr-depth=100"];
/** What clang then says; the number is not the reader's. */
const TOO_DEEP = /exceeded maximum depth of 100(?: calls)?/g;
/** Where a full stack has ended clang. */
const NESTED = "nested too deeply for clang in this browser";

/**
 * The newest standard clang knows of each language. C in clang's own mode, `gnu`: in the strict one
 * the C library hides what POSIX adds to C's headers, `M_PI`, `getline` and `nanosleep` too.
 */
export const LANGUAGE: Record<LanguageId, { driver: string; flags: string[] }> = {
  // A `main` of another type than `int` does not start, so clang's warning of it is an error.
  c: { driver: "clang", flags: ["-std=gnu23", "-Werror=main-return-type"] },
  // libc++'s own checks: an index out of a vector's bounds, an empty optional's value.
  cpp: {
    driver: "clang++",
    flags: [
      "-std=c++26",
      "-fwasm-exceptions",
      "-D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_DEBUG",
      ...DEPTH,
    ],
  },
};
export const FLAGS = [
  "--sysroot=/sysroot",
  "-resource-dir",
  "/resource",
  "-mcpu=lime1",
  // Exceptions and `longjmp` in WebAssembly's standard form, as the libraries are built.
  "-mllvm",
  "-wasm-use-legacy-eh=false",
  "-mllvm",
  "-wasm-enable-sjlj",
  // What WASI has no system call for, the C library emulates in the program.
  "-D_WASI_EMULATED_GETPID",
  "-D_WASI_EMULATED_MMAN",
  "-D_WASI_EMULATED_PROCESS_CLOCKS",
  "-D_WASI_EMULATED_SIGNAL",
  "-Wall",
  "-Wextra",
];
/**
 * What the standard leaves undefined ends the program with a message (runtime/ubsan.c). Two
 * checks are out: a call through a function pointer of another type traps by itself in
 * WebAssembly, and `vptr` needs a runtime in C++. The last option finds what a function writes past
 * the end of a local array, by a pointer or a function of the library. `local-bounds` would find an
 * index through a pointer, but does nothing without optimization.
 */
export const CHECKED = [
  "-fsanitize=undefined",
  "-fno-sanitize-recover=undefined",
  "-fno-sanitize=function,vptr",
  "-fstack-protector-strong",
];
const LINK = [
  // The stack of the program's data is as large as on Linux, and below everything else: an overflow
  // leaves the memory, and traps. How deep calls may nest is the browser's to say, and far less.
  "-Wl,-z,stack-size=8388608",
  "-Wl,--stack-first",
  "-Wl,--export=__stack_pointer",
  "-Wl,--max-memory=536870912",
  "-Wl,--strip-debug",
  "-lsetjmp",
  "-lwasi-emulated-getpid",
  "-lwasi-emulated-mman",
  "-lwasi-emulated-process-clocks",
  "-lwasi-emulated-signal",
];
/** Our own objects (./runtime): what every program is linked with, and what it may need. */
const RUNTIME = "/sysroot/lib/playground";
const LINK_ALL = [`${RUNTIME}/ubsan.o`, `${RUNTIME}/library.a`];
const LINK_CPP = [
  `${RUNTIME}/start.o`,
  `${RUNTIME}/std.o`,
  `${RUNTIME}/std.compat.o`,
  "-lunwind",
  // libc++'s waits for another thread (./runtime/library.c).
  "-Wl,--wrap=_ZNSt3__220__atomic_wait_nativeILm8EEEvPKvS2_",
  "-Wl,--wrap=_ZNSt3__226__atomic_wait_global_tableEPKvx",
];
/** The names for precompiled heads: one more than are kept, those of a page's playgrounds. */
const HEADS = [1, 2, 3, 4, 5].map((n) => `head-${n}`);
/**
 * What is precompiled is read whatever the optimization: clang asks for the same one, though it
 * changes nothing in a header but `__OPTIMIZE__`. The other options are always the same.
 */
const UNCHECKED = ["-fno-validate-pch"];

/** lld's warning of a `main` with one parameter: nothing can call it, and the program would trap. */
export const MISMATCH = /^wasm-ld: warning: function signature mismatch: main$/m;

/** What a run of clang or lld came to. */
export interface Ran {
  ok: boolean;
  stdout: string;
  stderr: string;
  /** What ended it if it did not end by itself. */
  stopped?: string;
}

/** Why clang or clangd ended in a trap, or by an error of the browser's. */
export function whyStopped(error: unknown): string {
  // Its own stack lies below everything else: one that is full leaves the memory.
  const deep = STACK_FULL.test(String(error)) || /out of bounds/i.test(String(error));
  return deep ? `the code is ${NESTED}` : `clang stopped: ${error}`;
}

const decode = (chunks: Uint8Array[]) => {
  const decoder = new TextDecoder();
  return chunks.map((c) => decoder.decode(c, { stream: true })).join("") + decoder.decode();
};

/** The arguments of a command as the driver prints it: quoted, with `\` before `"`, `\` and `$`. */
export function commandLine(line: string): string[] {
  const words = [...line.matchAll(/"((?:[^"\\]|\\.)*)"|[^\s"]+/g)].map(([word, quoted]) =>
    quoted === undefined ? word : quoted.replace(/\\(.)/g, "$1"),
  );
  // An empty first word: a command clang would run in its own process.
  return words[0] === "" ? words.slice(1) : words;
}

/**
 * clang's text about a source whose head is precompiled, as without: the head is a file of its
 * own to clang, at the root, which the source's first line includes.
 */
const inPlace = (text: string, main: string) =>
  text
    .replaceAll(
      `In file included from ${main}:1:\nIn file included from /${main}:`,
      `In file included from ${main}:`,
    )
    .replace(new RegExp(`(^|from )/(?=${main.replace(".", "\\.")}:)`, "gm"), "$1");

/** The options that name the standard library's modules a text imports; `load` gives them. */
export async function modulesOf(
  language: LanguageId,
  text: string,
  files: Files,
  load: (path: string) => Promise<Uint8Array>,
): Promise<string[]> {
  const imported = /^[ \t]*(?:export[ \t]+)?import[ \t]+std(\.compat)?[ \t]*;/m.exec(text);
  if (language === "c" || !imported) return [];
  const names = imported[1] ? ["std", "std.compat"] : ["std"];
  for (const name of names)
    if (!files.find(`${name}.pcm`)) files.write(`${name}.pcm`, await load(`${name}.pcm`));
  return names.map((name) => `-fmodule-file=${name}=/${name}.pcm`);
}

export class Toolchain {
  readonly language: LanguageId;
  readonly #module: WebAssembly.Module;
  readonly #load: (path: string) => Promise<Uint8Array>;
  readonly #files = new Files();
  /** The driver's answers, by its command line. */
  readonly #commands = new Map<string, string[][]>();
  /** The heads that are precompiled, by their text, the last used last: each the name of its files. */
  readonly #heads = new Map<string, string>();
  /** The last head that cannot be used: clang says something about it. */
  #refused = "";
  /** The task that has the files. */
  #last: Promise<unknown> = Promise.resolve();

  /** `load` gives a file of the package: a module of the standard library, when it is needed. */
  constructor(
    language: LanguageId,
    module: WebAssembly.Module,
    archives: Uint8Array[],
    load: (path: string) => Promise<Uint8Array>,
  ) {
    this.language = language;
    this.#module = module;
    this.#load = load;
    for (const archive of archives)
      for (const [path, content] of untar(archive)) this.#files.write(path, content);
    // The driver wants a directory for temporary files, though it writes none here.
    this.#files.root.entries.set("tmp", this.#files.directory());
  }

  /** clang's version, "23.1.8". */
  async version(): Promise<string> {
    const { stdout } = await this.#run(["clang", "--version"]);
    return /version (\S+)/.exec(stdout)?.[1] ?? "";
  }

  /**
   * Runs `task` once the ones before it are done: all of them use the same files. Not if the host
   * has cancelled it by then: two playgrounds of a page share the worker, and the other one waits.
   */
  exclusive<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const done = this.#last.then(() => {
      signal?.throwIfAborted();
      return task();
    });
    this.#last = done.catch(() => {});
    return done;
  }

  /**
   * Runs clang on the source. `options` say what to do with it (`-fsyntax-only`, `-S`, `-c`),
   * `frontend` holds options that only clang's frontend knows, not its driver.
   */
  async compile(source: Source, options: string[], frontend: string[] = []): Promise<Ran> {
    const main = MAIN[this.language];
    const modules = await modulesOf(this.language, source.text, this.#files, this.#load);
    let { text } = source;
    let precompiled = modules.length > 0 ? UNCHECKED : [];
    // C's headers are read in milliseconds; a preprocessed text names every file it was made of.
    if (this.language === "cpp" && modules.length === 0 && !options.includes("-E")) {
      const { head, rest } = splitHead(text);
      const name = await this.#precompiled(head);
      if (name) {
        text = rest;
        precompiled = ["-include-pch", `${name}.pch`, ...UNCHECKED];
      }
    }
    this.#files.write(main, text);
    const drive = (options: string[]) =>
      this.drive([...modules, ...options, main], [...precompiled, ...frontend]);
    let ran = await drive(options);
    if (ran.stopped && this.language === "cpp") {
      const again = await drive(["-fsyntax-only", ...SAFE_DEPTH]);
      if (!again.ok && !again.stopped)
        ran = { ...again, stderr: again.stderr.replace(TOO_DEEP, `is ${NESTED}`) };
    }
    return { ...ran, stderr: inPlace(ran.stderr, main) };
  }

  /** Links an object file `compile` wrote: the program, if lld finds no error. */
  async link(object: string, options: string[] = []): Promise<Ran & { program?: Uint8Array }> {
    const ran = await this.drive([
      object,
      ...LINK_ALL,
      ...(this.language === "cpp" ? LINK_CPP : []),
      ...LINK,
      ...options,
      "-o",
      "main.wasm",
    ]);
    const program = ran.ok && !MISMATCH.test(ran.stderr) ? this.output("main.wasm") : undefined;
    return program ? { ...ran, program } : ran;
  }

  /** A file that clang or lld wrote. */
  output(path: string): Uint8Array | undefined {
    return this.#files.read(path);
  }

  /** The name of the head's files, precompiled if it is not one of the last; undefined: not used. */
  async #precompiled(head: string): Promise<string | undefined> {
    if (head === "" || head === this.#refused) return undefined;
    let name = this.#heads.get(head);
    if (!name) {
      const used = [...this.#heads.values()];
      name = HEADS.find((n) => !used.includes(n)) as string;
      // clang shows lines of this file as long as the precompiled one is in use.
      this.#files.write(`${name}.hpp`, `#line 1 "${MAIN[this.language]}"\n${head}`);
      const compile = ["-x", "c++-header", `${name}.hpp`, "-o", `${name}.pch`];
      const { ok, stderr } = await this.drive(compile);
      // With a warning or an error it is not used: the compiler then says it again, in its place.
      if (!ok || stderr !== "") {
        this.#refused = head;
        return undefined;
      }
    }
    this.#heads.delete(head);
    this.#heads.set(head, name);
    const [oldest] = this.#heads.keys();
    if (this.#heads.size === HEADS.length) this.#heads.delete(oldest as string);
    return name;
  }

  /** Runs the commands clang's driver gives for `options`, until one fails. */
  async drive(options: string[], frontend: string[] = []): Promise<Ran> {
    const { driver, flags } = LANGUAGE[this.language];
    const key = options.join("\0");
    let commands = this.#commands.get(key);
    if (!commands) {
      const ran = await this.#run([driver, "-###", ...FLAGS, ...flags, ...options]);
      if (!ran.ok) return ran;
      commands = ran.stderr
        .split("\n")
        .filter((line) => line.startsWith(' "'))
        .map(commandLine);
      this.#commands.set(key, commands);
    }
    const all: Ran = { ok: true, stdout: "", stderr: "" };
    for (const command of commands) {
      const ran = await this.#run([...command, ...(command[1] === "-cc1" ? frontend : [])]);
      all.stdout += ran.stdout;
      all.stderr += ran.stderr;
      all.ok = ran.ok;
      if (ran.stopped) all.stopped = ran.stopped;
      if (!ran.ok) break;
    }
    return all;
  }

  /** One command, to its end. */
  async #run(args: string[]): Promise<Ran> {
    const written: Record<1 | 2, Uint8Array[]> = { 1: [], 2: [] };
    const wasi = new Wasi({
      files: this.#files,
      args,
      write: (stream, bytes) => written[stream].push(bytes.slice()),
    });
    const instance = await WebAssembly.instantiate(this.#module, {
      wasi_snapshot_preview1: wasi.imports as WebAssembly.ModuleImports,
    });
    const ended = wasi.run(instance);
    const [stdout, stderr] = [decode(written[1]), decode(written[2])];
    if ("status" in ended) return { ok: ended.status === 0, stdout, stderr };
    const stopped = whyStopped(ended.error);
    return { ok: false, stdout, stderr: `${stderr}error: ${stopped}\n`, stopped };
  }
}

/** A file of the package. */
export const load = async (path: string) => new Uint8Array(await (await fetch(path)).arrayBuffer());

/** A program of the package, and the file system it is to have. */
export async function loadProgram(path: string, language: LanguageId) {
  const [module, ...archives] = await Promise.all([
    WebAssembly.compileStreaming(fetch(path)),
    load("c.tar"),
    ...(language === "cpp" ? [load("cpp.tar")] : []),
  ]);
  return { module, archives };
}

/** Loads the toolchain from the package's files. */
export async function loadToolchain(language: LanguageId): Promise<Toolchain> {
  const { module, archives } = await loadProgram("llvm.wasm", language);
  return new Toolchain(language, module, archives, load);
}
