/**
 * The run worker of the LLVM IR package. `run` compiles the text for WebAssembly with clang, links
 * it with lld (./toolchain.ts) and runs the program with the reader's standard input and
 * arguments; without input it asks the reader for each line, if the browser can suspend the program
 * (JSPI). `check` compares what it left with the page's tests (../expectations.ts). `interpreter`,
 * which cannot wait, has LLVM's own interpreter take the program's steps one by one: it knows poison
 * and undefined behaviour, which a compiled program shows only by chance. `steps` is the same with
 * the values and the memory after each step (./steps.ts). The other outputs show what LLVM makes of
 * the text: the IR after passes, the control flow, the WebAssembly.
 *
 * Every text goes through LLVM's reader and verifier first (./reader.ts): a tool never gets one
 * they refuse. Nothing can interrupt a program from outside, so one that never ends is the host's
 * timeout, which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import { type Item, MAX_TRACE_STEPS, type Range, TRACE_KIND } from "@paidia/protocol";
import { type ProduceContext, type Produced, serve, type Server } from "@paidia/worker";
import { wasmText } from "../cc/listing.ts";
import { runProgram } from "../cc/program.ts";
import { check, type State } from "../expectations.ts";
import { endedWith } from "../ended.ts";
import { linkerErrors } from "./linker.ts";
import { type Finding, findings, untouched } from "./messages.ts";
import { type Asked, asked, type Pass } from "./passes.ts";
import { type Interpreted, loadReader, type NoStart, type Reader, type Step } from "./reader.ts";
import { exported, state } from "./state.ts";
import { stepsOf } from "./steps.ts";
import { definitions, mask, Source } from "./text.ts";
import { loadToolchain, runsWide, type Toolchain } from "./toolchain.ts";

/** `config.json`, written by modules/languages/llvm-ir.nix. */
interface Config {
  version: string;
  passes: Record<string, Pass>;
}

/** What the interpreter may take: a million steps are half a second. */
const LIMITS = { steps: 1_000_000, first: 150, memory: 64 * 1024 * 1024, depth: 1000 };
/** What the interpreter has of the C library (./runtime/interpreter.def). */
const LIBRARY =
  "printf, puts, putchar, getchar, malloc, calloc, free, exit, abort, memcpy, memmove, memset, strlen, strcmp, strcpy, atoi and abs";
/** Of a text for a 64-bit machine, where the browser cannot run one. */
const NO_MEMORY64 =
  "this text is for a 64-bit machine, and this browser cannot run such a program yet: it has no WebAssembly with 64-bit memories. The editor, the interpreter and the passes work all the same.";
/** The most warnings a run shows. */
const WARNINGS = 20;

const BOLD = "\x1b[1m";
const RED = "\x1b[31m";
const MAGENTA = "\x1b[35m";
const PLAIN = "\x1b[0m";

const ansi = (stream: "stdout" | "stderr", text: string): Item => ({
  kind: "text/x-ansi",
  data: { stream, text },
});

interface Message {
  place: string;
  kind: "error" | "warning" | "runtime error" | "undefined behaviour";
  text: string;
  range?: Range | undefined;
}
const message = (place: string, kind: Message["kind"], text: string, range?: Range): Message => ({
  place,
  kind,
  text,
  range,
});

/** As clang writes and colours what it says. */
function printed({ place, kind, text, range }: Message): Item {
  const [first = "", ...more] = text.split("\n");
  const head = `${BOLD}${place && `${place}: `}${kind === "warning" ? MAGENTA : RED}${kind}: ${PLAIN}${BOLD}${first}${PLAIN}`;
  return {
    ...ansi("stderr", `${[head, ...more].join("\n")}\n`),
    ...(range ? { source: range } : {}),
  };
}

/** The messages as text, and as diagnostics those that have a place in the document. */
function said(messages: Message[]): Item[] {
  const data = messages.flatMap(({ kind, text, range }) =>
    range ? [{ range, severity: kind === "warning" ? 2 : 1, source: "llvm", message: text }] : [],
  );
  return [
    ...messages.map(printed),
    ...(data.length > 0 ? [{ kind: "application/vnd.playground.diagnostics+json", data }] : []),
  ];
}

/** How the program ended. The `id` keeps its text apart from what the program wrote. */
const ending = (items: Item[]): Item[] =>
  items.map((item) => (item.kind === "text/x-ansi" ? { ...item, id: "end" } : item));

const shown = (source: Source, { severity, message: text, line, range }: Finding): Message =>
  message(source.place(line, range), severity === 1 ? "error" : "warning", text, range);

/** Why there is no program to run. */
function unstarted(source: Source, why: NoStart): Message {
  if (why === "main")
    return message("", "error", "there is no function `@main`, where a program starts");
  const main = definitions(source.lines.join("\n")).find(({ name }) => name === "@main");
  return message(
    main ? source.place(main.range.start.line, main.range) : "",
    "error",
    "a program starts at `@main` with no parameters, or with those that C has for it: `i32`, `i32, ptr` or `i32, ptr, ptr`",
    main?.range,
  );
}

/** The rows of a table that lists steps, with a gap where some are left out. */
function table(
  source: Source,
  { first = [], last = [], steps = 0, hidden = 0 }: Interpreted,
): Item {
  const row = ([number, line, of, value]: Step) => [
    number,
    source.hidden(line) ? "hidden" : source.number(line),
    `@${of}`,
    source.hidden(line) ? "" : source.code(line),
    value,
  ];
  const gap = steps - hidden > first.length + last.length ? [["…", "", "", "", ""]] : [];
  return {
    kind: "application/vnd.playground.table+json",
    data: {
      columns: ["Step", "Line", "Function", "Instruction", "Result"],
      rows: [...first.map(row), ...gap, ...last.map(row)],
    },
  };
}

/** What a run needs of its request. */
type Running = Pick<
  ProduceContext,
  "document" | "emit" | "print" | "step" | "signal" | "options" | "stdin" | "argv" | "input"
>;

function outputs(toolchain: Toolchain, reader: Reader, { version, passes }: Config): Server {
  /** The text, and the reasons it goes no further. */
  const read = ({ document }: Pick<ProduceContext, "document">) => {
    const source = new Source(document.text, document.firstLine);
    const checked = reader.check(source.text);
    const found = findings(source, checked);
    const errors = found.filter(({ severity }) => severity === 1).map((f) => shown(source, f));
    /** The reasons no program is made of it. */
    const refused = found
      .filter(({ severity, noProgram }) => severity === 1 || noProgram)
      .map((f) => shown(source, { ...f, severity: 1 }));
    return { source, checked, found, errors, refused };
  };

  const run = async (
    context: Running,
    /** For a check: gets what a program that no fault ended left; then its variables are exported. */
    ended?: (exports: WebAssembly.Exports, status: number) => void,
    /** Gets the warnings before the program runs. */
    warn: (items: Item[]) => unknown = context.emit,
  ): Promise<Produced> => {
    const { emit, print, step, stdin = "", argv = [], signal, options } = context;
    const { source, found, refused } = read(context);
    if (refused.length > 0) return { status: "error", items: said(refused) };
    const { text, wide, noStart } = reader.prepare("run", source.text, small(options["optimize"]));
    if (noStart) return { status: "error", items: said([unstarted(source, noStart)]) };
    if (wide && !runsWide())
      return { status: "error", items: said([message("", "error", NO_MEMORY64)]) };
    // What the editor says of the old way to write a type does not matter to the program.
    const warnings = found.filter(({ severity, fix }) => severity === 2 && !fix);
    warn(said(warnings.slice(0, WARNINGS).map((f) => shown(source, f))));
    step("compiling");
    const places = ended ? exported(source.text) : { definitions: "", names: [] };
    const program = await toolchain.exclusive(async () => {
      const compiled = await toolchain.compile(
        `${text}${places.definitions}`,
        wide,
        level(options["optimize"], "-O0"),
      );
      const words = tidy(compiled.stderr);
      if (words !== "") emit([ansi("stderr", words)]);
      if (!compiled.ok) return undefined;
      const { program, stderr } = await toolchain.link(wide, places.names);
      const errors = linkerErrors(stderr, source, wide);
      emit(
        said(errors.map(({ message: text, place, range }) => message(place, "error", text, range))),
      );
      return errors.length > 0 ? undefined : program;
    }, signal);
    if (!program) return "error";
    signal.throwIfAborted();
    step("the program");
    const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
    let explained = false;
    const { status, reason } = await runProgram(program, {
      args: ["main", ...argv],
      stdin,
      ask: () => context.input(),
      write: (fd, bytes) => {
        const stream = fd === 1 ? "stdout" : "stderr";
        print(stream, decoders[stream].decode(bytes, { stream: true }));
      },
      // Sends what was printed.
      beforeSleep: () => emit([]),
      wide,
      left: (exports, status) => {
        if (!explained) ended?.(exports, status);
      },
      onUndefined: (text, _file, line, column) => {
        explained = true;
        const at = line > 0 ? source.at(line - 1, column - 1) : undefined;
        const range = at && source.word(at);
        const place = line > 0 ? source.place(line - 1, range) : "";
        emit(ending(said([message(place, "runtime error", text, range)])));
      },
    });
    signal.throwIfAborted();
    if (status === 0) return "ok";
    // The error says why already.
    if (explained) return "error";
    const why = reason ?? endedWith(status);
    return { status: "error", items: ending([ansi("stderr", `${why}\n`)]) };
  };

  /** What the interpreter says of the program, and `listed`, the item with its steps. */
  const interpreted = (
    context: ProduceContext,
    listed: (source: Source, ran: Interpreted) => Item,
    limits = LIMITS,
  ): { status: "ok" | "error"; items: Item[] } => {
    const { source, errors } = read(context);
    if (errors.length > 0) return { status: "error", items: said(errors) };
    const ran = reader.interpret(source.text, {
      ...limits,
      argv: ["main", ...(context.argv ?? [])],
      stdin: context.stdin ?? "",
    });
    const items: Item[] = ran.printed ? [ansi("stdout", ran.printed)] : [];
    const failed = /\bmain\.ll:(\d+)/.exec(ran.stack ?? "")?.[1];
    const stopped = ["steps", "printed", "unknown"].includes(ran.kind) ? ran.line : undefined;
    const line = failed ? Number(failed) - 1 : (stopped ?? -1);
    const at = line >= 0 ? source.at(line, 0) : undefined;
    const range = at && source.whole(at.line);
    const place = line >= 0 ? source.place(line, range) : "";
    const say = (kind: "error" | "undefined behaviour", text: string) =>
      items.push(...ending(said([message(place, kind, text, range)])));
    switch (ran.kind) {
      case "ended":
        if (ran.status !== 0)
          items.push(...ending([ansi("stderr", `${endedWith(ran.status ?? 0)}\n`)]));
        break;
      case "aborted":
        items.push(...ending([ansi("stderr", "Aborted\n")]));
        break;
      case "undefined":
        say("undefined behaviour", `${ran.message}`.trim());
        break;
      case "poison":
        say("undefined behaviour", "`@main` returned poison: the program's status means nothing");
        break;
      case "unknown":
        say(
          "error",
          ran.message?.startsWith("@")
            ? `the interpreter does not know \`${ran.message}\`. Of the C library it has ${LIBRARY}.`
            : `the interpreter does not know the instruction \`${ran.message}\``,
        );
        break;
      case "steps":
        say("error", `stopped after ${LIMITS.steps.toLocaleString("en")} steps, the most it takes`);
        break;
      case "printed":
        say("error", "stopped after a megabyte of output, the most it keeps");
        break;
      case "memory":
        say("error", "the program's variables need more memory than the interpreter has");
        break;
      case "main":
      case "form":
        items.push(...said([unstarted(source, ran.kind)]));
        break;
      case "error":
        say("error", `the interpreter stopped: ${ran.message}`.trim());
    }
    if ((ran.first ?? []).length > 0) items.push(listed(source, ran));
    return { status: ran.kind === "ended" && ran.status === 0 ? "ok" : "error", items };
  };

  const interpreter = async (context: ProduceContext) => interpreted(context, table);

  /** The same steps to go through one by one, above how the program ended. What it printed is the table's to say. */
  const steps = async (context: ProduceContext): Promise<Produced> => {
    const { status, items } = interpreted(context, stepsOf, { ...LIMITS, first: MAX_TRACE_STEPS });
    const isTrace = ({ kind }: Item) => kind === TRACE_KIND;
    const isPrinted = ({ data }: Item) => (data as { stream?: string }).stream === "stdout";
    const words = items.filter((item) => item.kind === "text/x-ansi" && !isPrinted(item));
    return { status, items: [...items.filter(isTrace), ...words] };
  };

  /** The text after LLVM's passes, each line with the reader's line it comes from. */
  const optimized =
    (askedBy: (context: ProduceContext) => Asked, named: (pipeline: string) => string) =>
    async (context: ProduceContext): Promise<Produced> => {
      const { source, checked, errors } = read(context);
      if (errors.length > 0) return { status: "error", items: said(errors) };
      const { pipelines, notes } = askedBy(context);
      const forSize = small(context.options["optimize"]);
      const told: string[] = [];
      const passed = await toolchain.exclusive(async () => {
        let { text } = reader.prepare("opt", source.text, forSize);
        for (const pipeline of pipelines) {
          const ran = await toolchain.opt(text, pipeline);
          told.push(tidy(ran.stderr));
          if (!ran.ok) return undefined;
          text = toolchain.listing;
        }
        return text;
      }, context.signal);
      // The lines' places are debug information, which a text without any does not show.
      const words = told.join("").replace(/!dbg\b/.test(source.text) ? "" : /, !dbg !\d+/g, "");
      if (passed === undefined)
        return {
          status: "error",
          items: said([message("", "error", words.trim() || "`opt` failed")]),
        };
      const listing = reader.finish(passed);
      const alone = untouched(source);
      const [processor = ""] = (checked.triple ?? "").split("-");
      const head = [
        ...pipelines.map((pipeline) => `; opt -S ${named(pipeline)}`),
        ...notes.map((note) => `; ${note}`),
        ...(forSize ? ["; each function with the attribute `optsize`"] : []),
        // LLVM has no costs of a processor that is not in this build.
        ...(processor && !/^wasm/.test(processor)
          ? [`; without what LLVM knows of ${processor}`]
          : []),
      ];
      const { lines, dropped } = withoutNames(listing.text, source);
      const mappings = listing.mappings.flatMap(([from, to, line]) => {
        const start = source.at(line, 0);
        if (!start) return [];
        const shift = head.length + 1 - dropped;
        const end = { line: to + shift, character: (lines[to - dropped] ?? "").length };
        return [
          {
            from: { start: { line: from + shift, character: 0 }, end },
            to: source.whole(start.line),
          },
        ];
      });
      const text = [...head, "", ...lines].join("\n");
      return {
        status: "ok",
        items: [
          ...(alone ? [ansi("stderr", `${alone}\n`)] : []),
          // What a pass prints: an analysis (`print<domtree>`).
          ...(words ? [ansi("stdout", words)] : []),
          {
            kind: "application/vnd.playground.code+json",
            data: { language: "llvm-ir", text, mappings },
          },
        ],
      };
    };

  const graph = async (context: ProduceContext): Promise<Produced> => {
    const { source, errors } = read(context);
    if (errors.length > 0) return { status: "error", items: said(errors) };
    const items = reader
      .graph(source.text)
      .filter(({ nodes }) => !source.hidden(nodes[0]?.range[0] ?? 0))
      .flatMap(({ name, nodes, edges }, _, { length }): Item[] => [
        ...(length > 1 ? [ansi("stdout", `${BOLD}${name}${PLAIN}\n`)] : []),
        {
          kind: "application/vnd.playground.graph+json",
          data: {
            layout: "layered",
            nodes: nodes.map(({ id, range: place }) => {
              const range = source.range(place);
              return { id, label: id, ...(range ? { range } : {}) };
            }),
            edges: edges.map(({ from, to, label }) => ({ from, to, ...(label ? { label } : {}) })),
          },
        },
      ]);
    return items.length > 0
      ? { status: "ok", items }
      : { status: "error", items: said([message("", "error", "the text defines no function")]) };
  };

  const wasm = async (context: ProduceContext): Promise<Produced> => {
    const { source, refused } = read(context);
    if (refused.length > 0) return { status: "error", items: said(refused) };
    const { optimize } = context.options;
    const { text, wide } = reader.prepare("listing", source.text, small(optimize));
    return toolchain.exclusive(async () => {
      const ran = await toolchain.compile(text, wide, level(optimize, "-O1"), true);
      return ran.ok
        ? { status: "ok", items: [wasmText(toolchain.listing, source)] }
        : { status: "error", items: [ansi("stderr", tidy(ran.stderr))] };
    }, context.signal);
  };

  return {
    name: "llvm-ir",
    version,
    // While a program waits for a line, others compile and run: `exclusive` keeps the toolchain's files.
    sideBySide: ["run", "interpreter", "steps", "passes", "optimized", "graph", "wasm"],
    produce: {
      run: (context) => run(context),
      check: (context) =>
        check(context, async () => {
          const items: Item[] = [];
          let output = "";
          let left: State | undefined;
          const { document, step, signal, options } = context;
          const ran = await run(
            {
              ...{ document, step, signal, options },
              // Nobody is there to give a line.
              input: () => Promise.resolve(null),
              emit: (sent) => {
                items.push(...sent);
                return true;
              },
              print: (stream, text) => {
                if (stream === "stdout") output += text;
                return true;
              },
            },
            (exports, status) => {
              left = state(document.text, exports, output, status);
            },
            // Their text is not why a test fails.
            (warnings) => items.push(...warnings.filter(({ kind }) => kind !== "text/x-ansi")),
          );
          if (typeof ran !== "string") items.push(...(ran.items ?? []));
          return { items, ...(left ? { state: left } : {}) };
        }),
      interpreter,
      steps,
      passes: optimized(
        ({ document, options }) =>
          asked(document.text, [options["pass"], options["second"], options["third"]], passes),
        (pipeline) => `-passes='${pipeline}'`,
      ),
      optimized: optimized(
        ({ options }) => ({
          pipelines: [`default<${level(options["optimize"], "-O2").slice(1)}>`],
          notes: [],
        }),
        (pipeline) => `-${pipeline.slice("default<".length, -1)}`,
      ),
      graph,
      wasm,
    },
  };
}

/** The choice "os": LLVM's level 2 on functions that ask for little code. */
const small = (choice: string | undefined) => choice === "os";
/** The choice "o2" is -O2. */
const level = (choice: string | undefined, usual: string) =>
  small(choice) ? "-O2" : (choice?.replace(/^o/, "-O") ?? usual);

/**
 * What a tool says, without what is no news to the reader: that this LLVM knows WebAssembly alone,
 * and which file it writes.
 */
const tidy = (text: string) =>
  text.replace(
    /^.*(?:warning: failed to infer data layout|unable to (?:create|get) target|is not a recognized (?:feature|processor)).*\n|^Writing '[^']*'\.\.\.\n/gm,
    "",
  );

/** The lines LLVM puts before a module, but for those the reader has too. */
function withoutNames(text: string, source: Source): { lines: string[]; dropped: number } {
  const lines = text.trimEnd().split("\n");
  const own = /^\s*source_filename\b/m.test(mask(source.text));
  let dropped = 0;
  while (
    /^; ModuleID\b/.test(lines[0] ?? "") ||
    lines[0] === "" ||
    (!own && /^source_filename\b/.test(lines[0] ?? ""))
  ) {
    lines.shift();
    dropped++;
  }
  return { lines: lines.map((line) => line.trimEnd()), dropped };
}

serve(
  Promise.all([
    loadToolchain(),
    loadReader(),
    fetch("config.json").then((response) => response.json() as Promise<Config>),
  ]).then(([toolchain, reader, config]) => outputs(toolchain, reader, config)),
);
