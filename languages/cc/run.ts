/**
 * The run worker of the C and C++ packages. `run` compiles the document with clang, links it with
 * lld (./toolchain.ts) and runs the program (./program.ts) with the reader's standard input and
 * arguments; what it writes is shown as it comes. The other outputs show what clang says and makes
 * on the way: its messages, and the preprocessed source, LLVM's IR and the WebAssembly
 * (./listing.ts).
 *
 * Nothing can interrupt a program from outside, so one that never ends is the host's timeout,
 * which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { Item } from "@paidia/protocol";
import { type Produced, type ProduceContext, serve } from "@paidia/worker";
import { pieces, READABLE } from "./diagnostics.ts";
import { llvmIr, preprocessed, wasmText } from "./listing.ts";
import { runProgram } from "./program.ts";
import { MAIN, Source } from "./source.ts";
import { CHECKED, type Ran, type Toolchain } from "./toolchain.ts";
import { type Config, start } from "./worker.ts";

/**
 * A run spends its time in the compiler, which takes half as long without optimization; and no
 * undefined behaviour is optimized away before it is found.
 */
const OPTIMIZE = "-O0";
const FLUSH_MS = 40;

type Stream = "stdout" | "stderr";
const ansi = (stream: Stream, text: string): Item => ({
  kind: "text/x-ansi",
  data: { stream, text },
});

/** As clang colours what it says. */
const BOLD = "\x1b[1m";
const RED = "\x1b[31m";
const PLAIN = "\x1b[0m";

/** The program's output as items, at most one every 40 ms. */
class Output {
  readonly #emit: (items: Item[]) => void;
  readonly #decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
  #pending: { stream: Stream; text: string } | undefined;
  #flushed = performance.now();

  constructor(emit: (items: Item[]) => void) {
    this.#emit = emit;
  }

  write(stream: Stream, bytes: Uint8Array) {
    const text = this.#decoders[stream].decode(bytes, { stream: true });
    if (text === "") return;
    if (this.#pending?.stream !== stream) this.flush();
    this.#pending = { stream, text: (this.#pending?.text ?? "") + text };
    if (performance.now() - this.#flushed > FLUSH_MS) this.flush();
  }

  flush() {
    if (!this.#pending) return;
    const { stream, text } = this.#pending;
    this.#pending = undefined;
    this.#flushed = performance.now();
    this.#emit([ansi(stream, text)]);
  }
}

/** What clang and lld say, each diagnostic with its place in the document. */
const said = ({ stderr }: Ran, source: Source): Item[] =>
  pieces(stderr, source).map(({ text, range }) => ({
    ...ansi("stderr", text),
    ...(range ? { source: range } : {}),
  }));

function outputs(toolchain: Toolchain, { id, version, outputs }: Config) {
  const sourceOf = ({ document, context, firstLine }: ProduceContext) => {
    const before = context.filter((c) => c.role === "prelude" || c.role === "setup");
    return new Source(id, document.text, firstLine, before.map((c) => c.text).join("\n"));
  };
  const compile = (source: Source, options: string[]) =>
    toolchain.compile(source, options, [...READABLE, "-fcolor-diagnostics"]);

  const run = async (context: ProduceContext): Promise<Produced> => {
    const { emit, step, stdin = "", argv = [], signal } = context;
    const source = sourceOf(context);
    step("compiling");
    const linked = await toolchain.exclusive(async () => {
      const compiled = await compile(source, [OPTIMIZE, ...CHECKED, "-c", "-o", "main.o"]);
      emit(said(compiled, source));
      return compiled.ok ? toolchain.link("main.o") : compiled;
    }, signal);
    const program = "program" in linked ? linked.program : undefined;
    if (!program) {
      if ("program" in linked) emit(said(linked, source));
      return "error";
    }
    signal.throwIfAborted();
    step("the program");
    const output = new Output(emit);
    let undefinedBehaviour = false;
    const ended = await runProgram(program, {
      args: [MAIN[id].replace(/\..*/, ""), ...argv],
      stdin,
      write: (stream, bytes) => output.write(stream === 1 ? "stdout" : "stderr", bytes),
      beforeSleep: () => output.flush(),
      onUndefined: (message, file, line, column) => {
        undefinedBehaviour = true;
        output.flush();
        const place = file === "" ? "" : `${file}:${line}:${column}: `;
        const at = source.position(file, line, column);
        const text = `${BOLD}${place}${RED}runtime error: ${PLAIN}${BOLD}${message}${PLAIN}\n`;
        emit([{ ...ansi("stderr", text), ...(at ? { source: source.token(at) } : {}) }]);
      },
    });
    output.flush();
    if (ended.status === 0) return "ok";
    // The error says why already.
    if (undefinedBehaviour) return "error";
    const why = ended.reason ?? `The program ended with status ${ended.status}`;
    return { status: "error", items: [ansi("stderr", `${why}\n`)] };
  };

  /** clang's own text, with its lines of source: what the editor's diagnostics are made of. */
  const messages = async (context: ProduceContext): Promise<Produced> => {
    const source = sourceOf(context);
    const ran = await toolchain.exclusive(() => compile(source, ["-fsyntax-only"]), context.signal);
    return { status: ran.ok ? "ok" : "error", items: said(ran, source) };
  };

  /** An output that shows a file clang writes. */
  const listing =
    (action: string[], show: (text: string, source: Source) => Item) =>
    async (context: ProduceContext): Promise<Produced> => {
      const source = sourceOf(context);
      const { ran, text } = await toolchain.exclusive(async () => {
        // The choice "o2" is -O2; the preprocessed source has none.
        const optimize = context.options["optimize"]?.replace(/^o/, "-O");
        const ran = await compile(source, [optimize ?? OPTIMIZE, ...action, "-o", "listing"]);
        return { ran, text: new TextDecoder().decode(toolchain.output("listing")) };
      }, context.signal);
      return ran.ok
        ? { status: "ok", items: [show(text, source)] }
        : { status: "error", items: said(ran, source) };
    };

  serve({
    name: id,
    version,
    outputs,
    produce: {
      run,
      compile: messages,
      wasm: listing(["-S", "-gline-tables-only"], wasmText),
      "llvm-ir": listing(["-S", "-emit-llvm", "-gline-tables-only"], llvmIr),
      preprocessed: listing(["-E"], (text, source) => preprocessed(text, source, id)),
    },
  });
}

start(outputs);
