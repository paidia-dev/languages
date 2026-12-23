/**
 * The run worker of the Zig package. `run` compiles the document with Zig (./compiler.ts) and runs the
 * program (./program.ts) with the reader's input and arguments; what it writes is shown as it comes,
 * and where a site gives no input text it asks the reader for each line. `check` does the same with the
 * document's tests. The other outputs show what Zig makes on the way (./listing.ts).
 *
 * Nothing can interrupt a program from outside, so one that never ends is the host's timeout,
 * which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { type ProduceContext, type Produced, serve } from "@paidia/worker";
import { available, type Library, listLibraries } from "../libraries.ts";
import { programModule } from "../program-module.ts";
import { type Compiler, loadCompiler, type Request } from "./compiler.ts";
import { air, wasm, zir } from "./listing.ts";
import { items, type Message, said, stderr } from "./messages.ts";
import { Places } from "./places.ts";
import { loadPrinter, type Printer } from "./printer.ts";
import { type Ended, explain, runProgram } from "./program.ts";
import { producedOf, type Source } from "./source.ts";
import { Stderr } from "./stderr.ts";
import { report } from "./verdicts.ts";

interface Config {
  version: string;
  outputs: OutputDecl[];
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

const NOTHING = "There is nothing to run here: no `pub fn main` and no `test`.\n";

/** A program, ready to run. */
interface Program {
  bytes: Uint8Array;
  module: WebAssembly.Module;
  places: () => Places;
}

/** The browser's stack, for the functions of the program that are in it. */
const stack = () => new Error().stack ?? "";

function start(
  compiler: Compiler,
  printer: Printer,
  { version, outputs }: Config,
  libraries: Library[],
) {
  /** What a program that uses a module that is not there may use. */
  const told = (messages: Message[]): Item[] => {
    const shown = items(messages);
    if (libraries.length > 0 && messages.some((m) => m.message.startsWith("no module named")))
      shown.push(stderr(`This page has the modules ${available(libraries)}.\n`));
    return shown;
  };

  /** Compiles the document; the errors are shown if it has any. */
  const make = async (
    { emit, signal }: ProduceContext,
    source: Source,
    request: Request,
  ): Promise<Program | undefined> => {
    const bytes = await compiler.exclusive(async () => {
      const ran = await compiler.build(source, request);
      emit(told(said(ran, source)));
      return ran.ok ? compiler.program : undefined;
    }, signal);
    if (!bytes) return undefined;
    signal.throwIfAborted();
    const module = programModule(bytes);
    let places: Places | undefined;
    return { bytes, module, places: () => (places ??= new Places(bytes, module)) };
  };

  /** What the end of a program says beyond what the program has said itself. */
  const why = ({ status, error }: Ended, errors: Stderr, places: Places): Item[] => {
    if (errors.saysWhy || (status === 0 && error === undefined)) return [];
    if (error === undefined) return [stderr(`The program ended with status ${status}.\n`)];
    const { text, range } = errors.trace(
      places.calls(error instanceof Error ? (error.stack ?? "") : ""),
    );
    return [stderr(`${explain(error)}.\n${text}`, range)];
  };

  const run = async (context: ProduceContext): Promise<Produced> => {
    const { emit, step, print, stdin = "", argv = [], signal } = context;
    const source = producedOf(context);
    const { main, tests } = source.parts;
    // The tests are an output of their own.
    if (!main && tests) return "ok";
    if (!main) return { status: "error", items: [stderr(NOTHING)] };
    step("compiling");
    const program = await make(context, source, { what: "build-exe" });
    if (!program) return "error";
    signal.throwIfAborted();
    step("the program");

    const decoders = { 1: new TextDecoder(), 2: new TextDecoder() };
    const errors = new Stderr((text) => print("stderr", text), program.places, source);
    const ended = await runProgram(program.module, {
      args: argv,
      stdin,
      files: source.files,
      ask: () => context.input(),
      write: (stream, bytes) => {
        const text = decoders[stream].decode(bytes, { stream: true });
        if (stream === 1) print("stdout", text);
        else errors.write(text, stack);
      },
      // What is printed goes out before what `emit` sends.
      beforeSleep: () => emit([]),
      signal,
    });
    signal.throwIfAborted();
    const last = [...errors.end(), ...why(ended, errors, program.places())];
    return { status: ended.status === 0 ? "ok" : "error", items: last };
  };

  const check = async (context: ProduceContext): Promise<Produced> => {
    const { emit, step, signal } = context;
    const source = producedOf(context);
    if (!source.parts.tests) return "ok";
    step("compiling the tests");
    const program = await make(context, source, { what: "test" });
    if (!program) return "error";
    signal.throwIfAborted();
    step("the tests");

    let output = "";
    let shown = 0;
    const show = (ended: boolean) => {
      const { verdicts, printed, left } = report(output, ended);
      // The one that runs is not shown before it has a verdict, or the program has ended.
      const done = ended ? verdicts : verdicts.slice(0, -1);
      if (done.length > shown || ended)
        emit([
          {
            kind: "application/vnd.playground.verdicts+json",
            id: "verdicts",
            ...(shown > 0 ? { op: "replace" as const } : {}),
            data: done,
          },
        ]);
      shown = done.length;
      return { verdicts, printed, left };
    };
    const decoder = new TextDecoder();
    const errors = new Stderr(
      (text) => {
        output += text;
      },
      program.places,
      source,
    );
    const ended = await runProgram(program.module, {
      args: [],
      stdin: "",
      files: source.files,
      write: (stream, bytes) => {
        if (stream === 2) errors.write(decoder.decode(bytes, { stream: true }), stack);
      },
      beforeSleep: () => emit([]),
      signal,
      piped: true,
    });
    signal.throwIfAborted();
    const text = (items: Item[]) =>
      items.map((item) => (item.data as { text: string }).text).join("");
    output += text(errors.end());
    if (ended.error !== undefined) output += text(why(ended, errors, program.places()));
    const { printed, left } = show(true);
    const items = printed === "" ? [] : [stderr(printed)];
    if (left > 0) items.push(stderr(`${left === 1 ? "1 test" : `${left} tests`} did not run.\n`));
    return { status: ended.status === 0 ? "ok" : "error", items };
  };

  /** What Zig is asked for when an output shows the program itself: what `main` needs, or the tests. */
  const whole = ({ main }: Source["parts"]): Request["what"] => (main ? "build-exe" : "test");
  const none = (shown: Item[]): Produced =>
    shown.length > 0
      ? { status: "ok", items: shown }
      : { status: "error", items: [stderr("No function of this code is in the program.\n")] };

  serve({
    name: "zig",
    version,
    outputs,
    features: ["documentContext"],
    produce: {
      run,
      check,
      zir: async (context) => {
        const source = producedOf(context);
        const ran = await compiler.exclusive(() => compiler.zir(source), context.signal);
        return ran.ok
          ? { status: "ok", items: [zir(ran.stdout)] }
          : { status: "error", items: told(said(ran, source)) };
      },
      air: async (context) => {
        const source = producedOf(context);
        const ran = await compiler.exclusive(
          () =>
            compiler.build(source, {
              what: whole(source.parts),
              check: true,
              options: ["--verbose-air"],
            }),
          context.signal,
        );
        return ran.ok ? none(air(ran.stderr)) : { status: "error", items: told(said(ran, source)) };
      },
      wasm: async (context) => {
        const source = producedOf(context);
        const program = await make(context, source, { what: whole(source.parts) });
        if (!program) return "error";
        return none(wasm(printer(program.bytes), program.places(), source));
      },
    },
  });
}

world.starting(
  Promise.all([
    fetch("config.json").then((r) => r.json() as Promise<Config>),
    listLibraries(),
    loadPrinter(),
  ]).then(async ([config, libraries, printer]) =>
    start(await loadCompiler(libraries.flatMap((l) => l.files)), printer, config, libraries),
  ),
);
