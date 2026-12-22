/**
 * Flang and lld in the browser: one WebAssembly program (`flang.wasm`, ./compiler/driver.cpp) over
 * a file system in memory that holds Fortran's own modules, Flang's runtime and the C library.
 */
import { Commands, type Ran } from "../cc/commands.ts";
import type { Source } from "../cc/source.ts";
import { untar } from "../cc/tar.ts";
import { unpack } from "../pack.ts";
import { MAIN } from "./source.ts";

/** Where `library.tar` and a site's libraries are, and what they hold. */
const MODULES = "/modules";
const LIBRARY = "/lib";
const LIBRARIES = "/libraries";
/** The modules of the program that is compiled, which another one must not find. */
const MADE = "/made";

const FLANG = [
  ...["-triple", "wasm32-wasip1", "-target-cpu", "lime1"],
  ...["-fintrinsic-modules-path", MODULES, "-I", LIBRARIES, "-module-dir", MADE],
];
/**
 * What the standard leaves undefined ends the program with a message (./compiler/checks.cpp), and
 * the runtime allocates, which finds what is allocated already and what is not. Large local arrays,
 * and those whose size a program computes, are not on the stack, which is small.
 */
export const CHECKED = [
  "-checks",
  "-use-alloc-runtime",
  "-fdynamic-heap-array",
  "-fstack-array-size=10000",
].flatMap((option) => ["-mmlir", option]);
const LINK = [
  // The stack of the program's data is as large as on Linux, and below everything else: an overflow
  // leaves the memory, and traps. How deep calls may nest is the browser's to say, and far less.
  ...["-z", "stack-size=8388608", "--stack-first", "--export=__stack_pointer"],
  ...["--max-memory=1073741824", "--gc-sections", "--strip-debug"],
];

export class Compiler extends Commands {
  /** The objects of the site's libraries: lld takes those a program needs. */
  readonly #objects: string[] = [];

  /** `library` holds Fortran's modules, Flang's runtime and the C library; `libraries` a site's. */
  constructor(
    module: WebAssembly.Module,
    library: Uint8Array = new Uint8Array(1),
    libraries: Uint8Array[] = [],
  ) {
    super(module, "Flang");
    for (const [path, content] of untar(library)) this.files.write(path, content);
    for (const [name, content] of libraries.flatMap((own) => [...unpack(own)])) {
      this.files.write(`${LIBRARIES}/${name}`, content);
      if (name.endsWith(".o")) this.#objects.push(`${LIBRARIES}/${name}`);
    }
  }

  /** Runs Flang on a text; `options` say what to do with it. */
  flang(source: Pick<Source, "text">, options: string[], name = MAIN): Promise<Ran> {
    this.files.root.entries.set(MADE.slice(1), this.files.directory());
    this.files.write(name, source.text);
    return this.run(["flang", ...FLANG, ...options, name]);
  }

  /** Links `main.o`: the program, if lld finds no error. */
  async link(): Promise<Ran & { program?: Uint8Array }> {
    const ran = await this.run([
      ...["wasm-ld", `${LIBRARY}/crt1-command.o`, "main.o", `${LIBRARY}/support.o`],
      ...["--start-lib", ...this.#objects, "--end-lib"],
      ...["flang_rt", "quad", "wasi-emulated-signal", "wasi-emulated-process-clocks"].map(
        (l) => `-l${l}`,
      ),
      ...["-lwasi-emulated-getpid", "-lm", "-lc", "-lclang_rt.builtins", "-L", LIBRARY],
      ...LINK,
      ...["-o", "main.wasm"],
    ]);
    const program = ran.ok ? this.output("main.wasm") : undefined;
    return program ? { ...ran, program } : ran;
  }

  /** The files Flang wrote for the modules of the last text, by their names. */
  modules(): [name: string, content: Uint8Array][] {
    const made = this.files.find(MADE);
    return [...(made?.type === "directory" ? made.entries.keys() : [])].map((name) => [
      name,
      this.output(`${MADE}/${name}`) as Uint8Array,
    ]);
  }

  /** Adds a file for the texts that come. */
  add(path: string, content: Uint8Array): void {
    this.files.write(path, content);
  }
}

const load = async (path: string) => new Uint8Array(await (await fetch(path)).arrayBuffer());

/** Loads the compiler from the package's files, in a worker, with the site's libraries. */
export async function loadCompiler(libraries: string[]): Promise<Compiler> {
  const [module, library, ...others] = await Promise.all([
    WebAssembly.compileStreaming(fetch("flang.wasm")),
    load("library.tar"),
    ...libraries.map(load),
  ]);
  return new Compiler(module, library, others);
}
