/**
 * The run worker of the C and C++ packages. `run` compiles the document with clang, links it with
 * lld (./toolchain.ts), the sources beside the code too, and runs the program (./program.ts) with the reader's standard input and
 * arguments; what it writes is shown as it comes, and where a site gives no input text it asks the
 * reader for each line, if the browser can suspend the program (JSPI). The other outputs show what clang
 * says and makes on the way: its messages, the preprocessed source, LLVM's IR and the WebAssembly
 * (./listing.ts), and how the structs lie in memory (./layout.ts).
 *
 * Nothing can interrupt a program from outside, so one that never ends is the host's timeout,
 * which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { Item, Range } from "@paidia/protocol";
import { type ProduceContext, type Produced, serve } from "@paidia/worker";
import { others } from "../beside.ts";
import { endedWith } from "../ended.ts";
import type { Ran } from "./commands.ts";
import { pieces, READABLE } from "./diagnostics.ts";
import { layouts } from "./layout.ts";
import { linkerErrors } from "./linker.ts";
import { llvmIr, preprocessed, wasmText } from "./listing.ts";
import { runProgram } from "./program.ts";
import { MAIN, Source } from "./source.ts";
import { besideName, CHECKED, type Toolchain } from "./toolchain.ts";
import { type Config, start } from "./worker.ts";

/**
 * A run spends its time in the compiler, which takes half as long without optimization; and no
 * undefined behaviour is optimized away before it is found.
 */
const OPTIMIZE = "-O0";
/** clang's option for the lines that a listing's parts come from. */
const LINES_ONLY = "-gline-tables-only";
/** Those for the types too, also for one that nothing uses. */
const TYPES = ["-g", "-fno-eliminate-unused-debug-types"];

const ansi = (stream: "stdout" | "stderr", text: string): Item => ({
  kind: "text/x-ansi",
  data: { stream, text },
});

/** How the program ended. The `id` keeps it apart from what the program wrote to stderr. */
const ending = (item: Item): Item => ({ ...item, id: "end" });

/** As clang colours what it says. */
const BOLD = "\x1b[1m";
const RED = "\x1b[31m";
const PLAIN = "\x1b[0m";

/** What clang says, each diagnostic with its place in the document. */
const said = ({ stderr }: Ran, source: Source): Item[] =>
  pieces(stderr, source).map(({ text, range }) => ({
    ...ansi("stderr", text),
    ...(range ? { source: range } : {}),
  }));

function outputs(toolchain: Toolchain, { id, version }: Config) {
  /** The code as clang reads it. */
  const sourceOf = ({ document: { text, firstLine } }: ProduceContext) =>
    new Source(id, text, firstLine);
  /** Runs `task` once the toolchain is free, with the files beside this code in their place. */
  const inTurn = <T>({ document, signal }: ProduceContext, task: () => Promise<T>): Promise<T> =>
    toolchain.exclusive(() => {
      toolchain.place(others(document.files, MAIN[id]));
      return task();
    }, signal);
  /** A text that clang wrote. */
  const text = (path: string) => besideName(new TextDecoder().decode(toolchain.output(path)));
  const shown = [...READABLE, "-fcolor-diagnostics"];
  const compile = (source: Source, options: string[]) => toolchain.compile(source, options, shown);

  /** An error of ours in clang's style. */
  const error = (place: string, kind: string, message: string, range?: Range): Item => ({
    ...ansi(
      "stderr",
      `${BOLD}${place && `${place}: `}${RED}${kind}: ${PLAIN}${BOLD}${message}${PLAIN}\n`,
    ),
    ...(range ? { source: range } : {}),
  });

  /** Why lld made no program of `main.o` and the `objects` beside it. */
  const unlinked = async (said: string, source: Source, objects: string[]): Promise<Item[]> => {
    // clang's driver would drop the option as `--no-demangle`.
    const { stderr } = await toolchain.link("main.o", [...objects, "-Wl,-no-demangle"]);
    const lines = [OPTIMIZE, "-S", "-emit-llvm", LINES_ONLY, "-o", "listing"];
    const ir = (await compile(source, lines)).ok ? text("listing") : "";
    return linkerErrors(said, stderr, ir, source).map(({ message, place = "", range }) =>
      error(place, "error", message, range),
    );
  };

  const run = async (context: ProduceContext): Promise<Produced> => {
    const { emit, print, step, stdin = "", argv = [], signal } = context;
    const source = sourceOf(context);
    step("compiling");
    const program = await inTurn(context, async () => {
      const compiled = await compile(source, [OPTIMIZE, ...CHECKED, "-c", "-o", "main.o"]);
      emit(said(compiled, source));
      if (!compiled.ok) return undefined;
      const objects: string[] = [];
      for (const name of toolchain.sources()) {
        signal.throwIfAborted();
        const { ran, object } = await toolchain.compileFile(name, [OPTIMIZE, ...CHECKED], shown);
        emit(said(ran, source));
        if (!ran.ok) return undefined;
        objects.push(object);
      }
      const { program, stderr } = await toolchain.link("main.o", objects);
      // A warning of lld's: a function that is not what the code declares.
      if (stderr !== "")
        emit(program ? [ansi("stderr", stderr)] : await unlinked(stderr, source, objects));
      return program;
    });
    if (!program) return "error";
    signal.throwIfAborted();
    step("the program");
    const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
    let undefinedBehaviour = false;
    const ended = await runProgram(program, {
      args: [MAIN[id].replace(/\..*/, ""), ...argv],
      stdin,
      ask: () => context.input(),
      files: others(context.document.files, MAIN[id]),
      write: (fd, bytes) => {
        const stream = fd === 1 ? "stdout" : "stderr";
        print(stream, decoders[stream].decode(bytes, { stream: true }));
      },
      // Sends what was printed.
      beforeSleep: () => emit([]),
      onUndefined: (message, path, line, column) => {
        undefinedBehaviour = true;
        const file = besideName(path);
        const place = file === "" ? "" : `${file}:${line}:${column}`;
        const at = source.position(file, line, column);
        emit([ending(error(place, "runtime error", message, at && source.token(at)))]);
      },
    });
    signal.throwIfAborted();
    if (ended.status === 0) return "ok";
    // The error says why already.
    if (undefinedBehaviour) return "error";
    const why = ended.reason ?? endedWith(ended.status);
    return { status: "error", items: [ending(ansi("stderr", `${why}\n`))] };
  };

  /** clang's own text, with its lines of source: what the editor's diagnostics are made of. */
  const messages = async (context: ProduceContext): Promise<Produced> => {
    const source = sourceOf(context);
    const ran = await inTurn(context, () => compile(source, ["-fsyntax-only"]));
    return { status: ran.ok ? "ok" : "error", items: said(ran, source) };
  };

  /** An output that shows a file clang writes. */
  const listing =
    (action: string[], show: (text: string, source: Source, context: ProduceContext) => Item[]) =>
    async (context: ProduceContext): Promise<Produced> => {
      const source = sourceOf(context);
      // The choice "o2" is -O2; the preprocessed source has none.
      const optimize = context.options["optimize"]?.replace(/^o/, "-O");
      return inTurn(context, async () => {
        const ran = await compile(source, [optimize ?? OPTIMIZE, ...action, "-o", "listing"]);
        return ran.ok
          ? { status: "ok", items: show(text("listing"), source, context) }
          : { status: "error", items: said(ran, source) };
      });
    };

  serve({
    name: id,
    version,
    // While a program waits for a line, others compile and run: `inTurn` keeps the toolchain's files.
    sideBySide: ["run", "compile", "wasm", "llvm-ir", "preprocessed", "layout"],
    produce: {
      run,
      compile: messages,
      wasm: listing(["-S", LINES_ONLY], (text, source) => [wasmText(text, source)]),
      "llvm-ir": listing(["-S", "-emit-llvm", LINES_ONLY], (text, source) => [
        llvmIr(text, source),
      ]),
      preprocessed: listing(["-E"], (text, source) => [preprocessed(text, source, id)]),
      layout: listing(["-S", "-emit-llvm", ...TYPES], (text, source, { document }) => {
        const beside = others(document.files, MAIN[id]).map(({ name }) => name);
        return layouts(text, source, (file) => source.holds(file) || beside.includes(file));
      }),
    },
  });
}

start(outputs);
