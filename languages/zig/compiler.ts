/**
 * Zig in the browser: one WebAssembly program (`zig.wasm`) over a file system in memory that holds its
 * library. It generates WebAssembly itself and links it itself; what a program needs beside, the
 * functions the generator calls (`compiler_rt.o`), was compiled when the package was built.
 */
import { Commands, type Ran } from "../cc/commands.ts";
import { untar } from "../cc/tar.ts";
import type { Files } from "../cc/wasi.ts";
import { unpack } from "../pack.ts";
import type { Module } from "./libraries.ts";
import { MAIN, type Source } from "./source.ts";

/** Where the library, what Zig keeps of it, a site's libraries and the reader's files are. */
const LIBRARY = "lib";
const CACHE = "cache";
const LIBRARIES = "libraries";
const WORK = "work";
/**
 * Zig finds its library at `/lib`, but what a command names only below its working directory: there
 * the directory of the libraries and the object are under these names too.
 */
const NAMED = ".libraries";
const RUNTIME = ".compiler_rt.o";

const TARGET = [
  // Without `-fno-llvm` a check that makes no program asks for LLVM, which is not here.
  ...["-target", "wasm32-wasi", "-fno-llvm", "-fno-compiler-rt", "-fno-ubsan-rt"],
  ...["--color", "on", "-freference-trace=32"],
];
const LINK = [
  // As much of a stack as on Linux, below everything else: an overflow leaves the memory, and traps.
  ...["--stack", "8388608", "--max-memory=1073741824", RUNTIME],
];

/** What Zig is asked for: a program, a program of the tests, or to check either without making it. */
export interface Request {
  what: "build-exe" | "test";
  options?: string[];
  check?: boolean;
}

export class Compiler extends Commands {
  /** The options that name a site's libraries to the program. */
  readonly #modules: string[];

  /** `library` holds Zig's library and `compiler_rt.o`, `libraries` a site's. */
  constructor(module: WebAssembly.Module, library: Uint8Array, libraries: Uint8Array[] = []) {
    super(module, "Zig", {
      preopens: [
        [".", WORK],
        [`/${LIBRARY}`, LIBRARY],
        [`/${CACHE}`, CACHE],
      ],
      throwsAtExit: true,
    });
    for (const name of [CACHE, WORK, LIBRARIES]) this.#empty(name);
    for (const [path, content] of untar(library)) this.files.write(`${LIBRARY}/${path}`, content);
    const added: Module[] = [];
    for (const own of libraries)
      for (const [path, content] of unpack(own))
        if (path === "modules.json") added.push(...JSON.parse(new TextDecoder().decode(content)));
        else this.files.write(`${LIBRARIES}/${path}`, content);
    this.#modules = [
      ...added.filter((m) => m.offered).flatMap(({ name }) => ["--dep", name]),
      `-Mroot=${MAIN}`,
      ...added.flatMap(({ name, root, needs }) => [
        ...needs.flatMap(([as, module]) => ["--dep", `${as}=${module}`]),
        `-M${name}=${NAMED}/${root}`,
      ]),
    ];
  }

  /** All files, for the language server. */
  get tree(): Files {
    return this.files;
  }

  #empty(name: string): void {
    this.files.root.entries.set(name, this.files.directory());
  }

  /** Gives what is at `path` a name in the working directory. */
  #name(name: string, path: string): void {
    const work = this.files.find(WORK);
    const node = this.files.find(path);
    if (work?.type === "directory" && node) work.entries.set(name, node);
  }

  #begin({ text, files }: Pick<Source, "text" | "files">): void {
    this.#empty(WORK);
    // What Zig read of its library it keeps in `z`; the rest is of one program.
    const cache = this.files.find(CACHE);
    if (cache?.type === "directory")
      for (const name of [...cache.entries.keys()]) if (name !== "z") cache.entries.delete(name);
    for (const file of files) this.files.write(`${WORK}/${file.name}`, file.text);
    this.#name(NAMED, LIBRARIES);
    this.#name(RUNTIME, `${LIBRARY}/compiler_rt.o`);
    this.files.write(`${WORK}/${MAIN}`, text);
  }

  /** Asks Zig for a program or a check. */
  build(source: Pick<Source, "text" | "files">, request: Request): Promise<Ran> {
    const { what, options = [], check = false } = request;
    this.#begin(source);
    return this.run([
      ...["zig", what, ...TARGET, ...(check ? ["-fno-emit-bin"] : LINK), ...options],
      ...(what === "test" ? ["--test-no-exec"] : []),
      ...(check ? [] : ["-femit-bin=main.wasm"]),
      ...this.#modules,
    ]);
  }

  /** The program that `build` made. */
  get program(): Uint8Array | undefined {
    return this.output(`${WORK}/main.wasm`);
  }

  /** What Zig reads in the text, before it knows a type. */
  zir(source: Pick<Source, "text" | "files">): Promise<Ran> {
    this.#begin(source);
    return this.run(["zig", "ast-check", "-t", "--color", "on", MAIN]);
  }
}

const load = async (path: string) => new Uint8Array(await (await fetch(path)).arrayBuffer());

/** Loads the compiler from the package's files, in a worker, with the site's libraries. */
export async function loadCompiler(libraries: string[]): Promise<Compiler> {
  const [module, library, ...others] = await Promise.all([
    WebAssembly.compileStreaming(fetch("zig.wasm")),
    load("library.tar"),
    ...libraries.map(load),
  ]);
  return new Compiler(module, library, others);
}
