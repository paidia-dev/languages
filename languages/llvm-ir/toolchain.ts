/**
 * LLVM's tools on a text of LLVM IR, in the browser: `opt` for its passes, clang to compile a text
 * for WebAssembly and lld to link it with the C library, all of them the program of the C package
 * (../cc/commands.ts).
 */
import { Commands, type Ran } from "../cc/commands.ts";
import { untar } from "../cc/tar.ts";
import { MAIN } from "./text.ts";

const LIBRARY = "/sysroot/lib/wasm32-wasip1";
/** The C package's own objects (../cc/runtime), and this package's (./runtime). */
const RUNTIME = ["/sysroot/lib/playground/ubsan.o", "/sysroot/lib/playground/library.a", "lp64.a"];
/** As C's `longjmp' is compiled, in WebAssembly's standard form of exceptions. */
const JUMPS = ["-mllvm", "-wasm-enable-sjlj", "-mllvm", "-wasm-use-legacy-eh=false"];

export class Toolchain extends Commands {
  /** `archive` holds the C library, `adapters` the functions of ./runtime. */
  constructor(module: WebAssembly.Module, archive: Uint8Array, adapters: Uint8Array) {
    super(module);
    for (const [path, content] of untar(archive)) this.files.write(path, content);
    this.files.write("lp64.a", adapters);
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

  /** Compiles a text for WebAssembly: `assembly` into `listing`, else into an object. */
  compile(text: string, optimize: string, assembly = false): Promise<Ran> {
    this.files.write(MAIN, text);
    return this.run([
      ...["clang", "-cc1", "-triple", "wasm32-unknown-wasip1", "-target-cpu", "lime1"],
      ...["-Wno-override-module", ...JUMPS, optimize, "-x", "ir", MAIN],
      ...(assembly ? ["-S", "-o", "listing"] : ["-emit-obj", "-o", "main.o"]),
    ]);
  }

  /** Links what `compile` made: the program, if lld finds no error. */
  async link(): Promise<Ran & { program?: Uint8Array }> {
    const ran = await this.run([
      ...["wasm-ld", "-m", "wasm32", `-L${LIBRARY}`, `${LIBRARY}/crt1-command.o`, "main.o"],
      ...RUNTIME,
      // As the C package links (../cc/toolchain.ts).
      ...["-z", "stack-size=8388608", "--stack-first", "--export=__stack_pointer"],
      ...["--max-memory=536870912", "--strip-debug", "--no-demangle"],
      ...["getpid", "mman", "process-clocks", "signal"].map((name) => `-lwasi-emulated-${name}`),
      ...["-lsetjmp", "-lm", "-lc"],
      "/resource/lib/wasm32-unknown-wasip1/libclang_rt.builtins.a",
      ...["-o", "main.wasm"],
    ]);
    const program = ran.ok ? this.output("main.wasm") : undefined;
    return program ? { ...ran, program } : ran;
  }
}

const load = async (path: string) => new Uint8Array(await (await fetch(path)).arrayBuffer());

/** Loads the tools from the package's files. */
export async function loadToolchain(): Promise<Toolchain> {
  const [module, archive, adapters] = await Promise.all([
    WebAssembly.compileStreaming(fetch("llvm.wasm")),
    load("c.tar"),
    load("lp64.a"),
  ]);
  return new Toolchain(module, archive, adapters);
}
