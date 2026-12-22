/**
 * clang and lld in the browser: one WebAssembly program (`llvm.wasm`, LLVM's own multicall
 * `llvm-driver`, modules/languages/_cc/toolchain.nix) over a file system in memory that holds the
 * headers and libraries of the WASI SDK.
 *
 * clang's driver starts a process for each step; a WebAssembly program has none to start. So the
 * driver only says what it would run (`-###`), and each command runs here, one instance each.
 *
 * C++'s headers take seconds to read. The text's head of `#include`s is precompiled the first
 * time (`-emit-pch`), and read back while it stays the same: a check, a completion or a run then
 * reads the reader's own lines only. The standard library's modules (`import std;`) take several
 * times as long: they are compiled when the package is built (./modules.ts), and loaded when a
 * text first imports them.
 */
import { type LanguageId, MAIN, type Source, splitHead } from "./source.ts";
import { untar } from "./tar.ts";
import { Files, Wasi } from "./wasi.ts";

/** The newest standard clang knows of each language, and the warnings a teacher would turn on. */
export const LANGUAGE: Record<LanguageId, { driver: string; flags: string[] }> = {
  c: { driver: "clang", flags: ["-std=c23"] },
  // libc++'s own checks: an index out of a vector's bounds, an empty optional's value.
  cpp: {
    driver: "clang++",
    flags: [
      "-std=c++26",
      "-fwasm-exceptions",
      "-D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_DEBUG",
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
 * WebAssembly, and `vptr` needs a runtime in C++.
 */
export const CHECKED = [
  "-fsanitize=undefined",
  "-fno-sanitize-recover=undefined",
  "-fno-sanitize=function,vptr",
];
const LINK = [
  // The stack is as large as on Linux, below the data: an overflow leaves the memory, and traps.
  "-Wl,-z,stack-size=8388608",
  "-Wl,--stack-first",
  "-Wl,--export=__stack_pointer",
  "-Wl,--max-memory=536870912",
  "-Wl,--strip-debug",
  "-lsetjmp",
  "-lc-printscan-long-double",
  "-lwasi-emulated-getpid",
  "-lwasi-emulated-mman",
  "-lwasi-emulated-process-clocks",
  "-lwasi-emulated-signal",
];
const RUNTIME = "/sysroot/lib/playground";
const LINK_CPP = [`${RUNTIME}/start.o`, `${RUNTIME}/std.o`, `${RUNTIME}/std.compat.o`, "-lunwind"];
const HEAD = "head.pch";
/**
 * What is precompiled is read whatever the optimization: clang asks for the same one, though it
 * changes nothing in a header but `__OPTIMIZE__`. The other options are always the same.
 */
const UNCHECKED = ["-fno-validate-pch"];

/** What a run of clang or lld came to. */
export interface Ran {
  ok: boolean;
  stdout: string;
  stderr: string;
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
  /** The head that is precompiled in `HEAD`; not `usable`: clang says something about it. */
  #head = { text: "", usable: false };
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
      if (await this.#precompile(head)) {
        text = rest;
        precompiled = ["-include-pch", HEAD, ...UNCHECKED];
      }
    }
    this.#files.write(main, text);
    const ran = await this.drive([...modules, ...options, main], [...precompiled, ...frontend]);
    return { ...ran, stderr: inPlace(ran.stderr, main) };
  }

  /** Links an object file `compile` wrote: the program, or what lld said. */
  async link(object: string): Promise<Ran & { program?: Uint8Array }> {
    const ran = await this.drive([
      object,
      `${RUNTIME}/ubsan.o`,
      ...(this.language === "cpp" ? LINK_CPP : []),
      ...LINK,
      "-o",
      "main.wasm",
    ]);
    const program = ran.ok ? this.output("main.wasm") : undefined;
    return program ? { ...ran, program } : ran;
  }

  /** A file that clang or lld wrote. */
  output(path: string): Uint8Array | undefined {
    return this.#files.read(path);
  }

  /** Precompiles the head unless it is the last one; false if it cannot be used. */
  async #precompile(head: string): Promise<boolean> {
    if (head === "") return false;
    if (this.#head.text !== head) {
      this.#files.write("head.hpp", `#line 1 "${MAIN[this.language]}"\n${head}`);
      const { ok, stderr } = await this.drive(["-x", "c++-header", "head.hpp", "-o", HEAD]);
      // With a warning or an error it is not used: the compiler then says it again, in its place.
      this.#head = { text: head, usable: ok && stderr === "" };
    }
    return this.#head.usable;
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
    const stderr = decode(written[2]);
    return {
      ok: "status" in ended && ended.status === 0,
      stdout: decode(written[1]),
      stderr: "status" in ended ? stderr : `${stderr}error: ${args[0]} stopped: ${ended.error}\n`,
    };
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
