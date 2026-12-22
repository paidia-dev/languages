/**
 * The run worker of the Fortran package. `run` compiles the document with Flang, links it with lld
 * (./compiler.ts) and runs the program (./program.ts) with the reader's input and arguments; what it
 * writes is shown as it comes, and where a site gives no input text it asks the reader for each
 * line. The other outputs show what Flang makes on the way: the syntax tree, its own intermediate
 * language, LLVM's IR and the WebAssembly (./listing.ts).
 *
 * Nothing can interrupt a program from outside, so one that never ends is the host's timeout,
 * which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { type Produced, type ProduceContext, serve } from "@paidia/worker";
import { llvmIr, wasmText } from "../cc/listing.ts";
import type { Source } from "../cc/source.ts";
import { available, type Library, listLibraries } from "../libraries.ts";
import { CHECKED, type Compiler, loadCompiler } from "./compiler.ts";
import { hlfir, syntaxTree } from "./listing.ts";
import { items, linkerSaid, type Message, said, Stderr, stderr } from "./messages.ts";
import { runProgram } from "./program.ts";
import { producedOf } from "./source.ts";

interface Config {
  version: string;
  outputs: OutputDecl[];
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/**
 * A run spends its time in the compiler, and what the standard leaves undefined is as the program has
 * it: an optimized recursion without end is a loop without end.
 */
const OPTIMIZE = "-O0";
const LINES_ONLY = "-debug-info-kind=line-tables-only";

function start(compiler: Compiler, { version, outputs }: Config, libraries: Library[]) {
  const text = (path: string) => new TextDecoder().decode(compiler.output(path));

  /** What a program that uses a module that is not there may use. */
  const told = (messages: Message[]): Item[] => {
    const shown = items(messages);
    if (
      libraries.length > 0 &&
      messages.some((m) => /Source file '\w+\.mod' was not found/.test(m.message))
    )
      shown.push(stderr(`This page has the modules ${available(libraries)}.\n`));
    return shown;
  };

  const run = async (context: ProduceContext): Promise<Produced> => {
    const { emit, step, print, stdin = "", argv = [], signal } = context;
    const source = producedOf(context);
    step("compiling");
    const program = await compiler.exclusive(async () => {
      const ran = await compiler.flang(source, [
        OPTIMIZE,
        ...CHECKED,
        "-fcolor-diagnostics",
        "-emit-obj",
        "-o",
        "main.o",
      ]);
      emit(told(said(ran, source)));
      if (!ran.ok) return undefined;
      const { program, stderr: output } = await compiler.link();
      if (!program) {
        // Which line uses a name that nothing defines, LLVM's IR says.
        const listed = await compiler.flang(source, [LINES_ONLY, "-emit-llvm", "-o", "listing"]);
        emit(items(linkerSaid(output, listed.ok ? text("listing") : "", source)));
      }
      return program;
    }, signal);
    if (!program) return "error";
    signal.throwIfAborted();
    step("the program");

    const decoders = { 1: new TextDecoder(), 2: new TextDecoder() };
    const errors = new Stderr((text) => print("stderr", text));
    const ended = await runProgram(program, {
      args: argv,
      stdin,
      ask: () => context.input(),
      write: (stream, bytes) => {
        const text = decoders[stream].decode(bytes, { stream: true });
        if (stream === 1) print("stdout", text);
        else errors.write(text);
      },
      // What is printed goes out before what `emit` sends.
      beforeSleep: () => emit([]),
    });
    signal.throwIfAborted();
    const error = errors.end(source);
    if (error) return { status: "error", items: [error] };
    if (ended.reason !== undefined)
      return { status: "error", items: [stderr(`${ended.reason}.\n`)] };
    if (ended.status === 0) return "ok";
    return {
      status: "error",
      items: errors.saysWhy ? [] : [stderr(`The program ended with status ${ended.status}.\n`)],
    };
  };

  /** An output that shows a text Flang writes: to a file, or else to its standard output. */
  const listing =
    (options: string[], show: (text: string, source: Source) => Item) =>
    async (context: ProduceContext): Promise<Produced> => {
      const source = producedOf(context);
      const { ran, written } = await compiler.exclusive(async () => {
        const ran = await compiler.flang(source, options);
        return {
          ran,
          written: options.includes("listing") && ran.ok ? text("listing") : ran.stdout,
        };
      }, context.signal);
      return ran.ok
        ? { status: "ok", items: [show(written, source)] }
        : { status: "error", items: told(said(ran, source)) };
    };
  const TO_FILE = ["-o", "listing"];

  serve({
    name: "fortran",
    version,
    outputs,
    produce: {
      run,
      tree: listing(["-fdebug-dump-parse-tree"], syntaxTree),
      hlfir: listing(["-emit-hlfir", ...TO_FILE], hlfir),
      "llvm-ir": listing([LINES_ONLY, "-emit-llvm", ...TO_FILE], llvmIr),
      wasm: listing([LINES_ONLY, "-fverbose-asm", "-S", ...TO_FILE], wasmText),
    },
  });
}

world.starting(
  Promise.all([
    fetch("config.json").then((r) => r.json() as Promise<Config>),
    listLibraries(),
  ]).then(async ([config, libraries]) =>
    start(await loadCompiler(libraries.flatMap((l) => l.files)), config, libraries),
  ),
);
