/**
 * LLVM's tools on a text of LLVM IR, in the browser: `opt` for its passes, clang to compile a text
 * for WebAssembly and lld to link it with the C library, all of them the program of the C package
 * (../cc/commands.ts).
 */
import { Commands, type Ran } from "../cc/commands.ts";
import { untar } from "../cc/tar.ts";
import { MAIN } from "./text.ts";

/** A processor of WebAssembly's, with what a program for it is linked with. */
interface Target {
  triple: string;
  /** How lld calls it. */
  machine: string;
  /** The C library: what starts the program, before its object, and what is taken from as needed. */
  start: string;
  libraries: string[];
}
const WASI = "/sysroot/lib/wasm32-wasip1";
/** Pointers of 32 bits: wasi-libc, and the C package's own objects (../cc/runtime). */
const NARROW: Target = {
  triple: "wasm32-unknown-wasip1",
  machine: "wasm32",
  start: `${WASI}/crt1-command.o`,
  libraries: [
    "/sysroot/lib/playground/ubsan.o",
    "/sysroot/lib/playground/library.a",
    "/program.a",
    `-L${WASI}`,
    ...["getpid", "mman", "process-clocks", "signal"].map((name) => `-lwasi-emulated-${name}`),
    ...["-lsetjmp", "-lm", "-lc"],
    "/resource/lib/wasm32-unknown-wasip1/libclang_rt.builtins.a",
  ],
};
/** Of 64 bits: Emscripten's C library. wasi-libc has no such build. */
const WIDE: Target = {
  triple: "wasm64-unknown-emscripten",
  machine: "wasm64",
  start: "/wide/crt1.o",
  libraries: [
    "-L/wide",
    ...["program", "standalone", "c", "malloc", "builtins"].map((l) => `-l${l}`),
  ],
};

/** A module whose memory is addressed with 64 bits. */
const MEMORY64 = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 5, 3, 1, 4, 1]);
/** Whether this browser runs a program whose pointers have 64 bits. */
export const runsWide = (): boolean => WebAssembly.validate(MEMORY64);

/** As C's `longjmp' is compiled, in WebAssembly's standard form of exceptions. */
const JUMPS = ["-mllvm", "-wasm-enable-sjlj", "-mllvm", "-wasm-use-legacy-eh=false"];

const load = async (path: string) => new Uint8Array(await (await fetch(path)).arrayBuffer());

export class Toolchain extends Commands {
  #hasWide = false;

  /** `archive` holds the C library for 32 bits, `runtime` the functions of ./runtime. */
  constructor(module: WebAssembly.Module, archive: Uint8Array, runtime: Uint8Array) {
    super(module);
    for (const [path, content] of untar(archive)) this.files.write(path, content);
    this.files.write("program.a", runtime);
  }

  /** The C library for 64 bits, fetched for the first program that needs it. */
  async #loadWide(): Promise<void> {
    if (this.#hasWide) return;
    for (const [path, content] of untar(await load("wide.tar"))) this.files.write(path, content);
    this.#hasWide = true;
  }

  /** A text that LLVM wrote: what the last command was told to call `listing`. */
  get listing(): string {
    return new TextDecoder().decode(this.output("listing"));
  }

  /** Runs LLVM's passes over a text; `listing` is what they make of it. */
  opt(text: string, passes: string): Promise<Ran> {
    this.files.write(MAIN, text);
    return this.run(["opt", "-S", `-passes=${passes}`, MAIN, "-o", "listing"]);
  }

  /**
   * Compiles a text for WebAssembly: `assembly` into `listing`, else into an object. `wide`: with
   * pointers of 64 bits.
   */
  compile(text: string, wide: boolean, optimize: string, assembly = false): Promise<Ran> {
    this.files.write(MAIN, text);
    return this.run([
      ...["clang", "-cc1", "-triple", (wide ? WIDE : NARROW).triple, "-target-cpu", "lime1"],
      ...["-Wno-override-module", ...JUMPS, optimize, "-x", "ir", MAIN],
      ...(assembly ? ["-S", "-o", "listing"] : ["-emit-obj", "-o", "main.o"]),
    ]);
  }

  /**
   * Links what `compile` made: the program, if lld finds no error. Of the variables `exported` it exports the
   * addresses.
   */
  async link(
    wide: boolean,
    exported: readonly string[] = [],
  ): Promise<Ran & { program?: Uint8Array }> {
    if (wide) await this.#loadWide();
    const { machine, start, libraries } = wide ? WIDE : NARROW;
    const ran = await this.run([
      ...["wasm-ld", "-m", machine, start, "main.o"],
      // As the C package links (../cc/toolchain.ts).
      ...["-z", "stack-size=8388608", "--stack-first", "--export=__stack_pointer"],
      ...exported.map((name) => `--export-if-defined=${name}`),
      ...["--max-memory=536870912", "--strip-debug", "--no-demangle"],
      ...libraries,
      ...["-o", "main.wasm"],
    ]);
    const program = ran.ok ? this.output("main.wasm") : undefined;
    return program ? { ...ran, program } : ran;
  }
}

/** Loads the tools from the package's files. */
export async function loadToolchain(): Promise<Toolchain> {
  const [module, archive, runtime] = await Promise.all([
    WebAssembly.compileStreaming(fetch("llvm.wasm")),
    load("c.tar"),
    load("program.a"),
  ]);
  return new Toolchain(module, archive, runtime);
}
