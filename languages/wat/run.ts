/**
 * The run worker of the WebAssembly package: serves `run` and `binary`.
 *
 * `run` turns the text into a binary with wasm-tools (compiler.ts), and gives
 * it to the browser's own engine: the module is instantiated, which runs its
 * `start` function; then its functions are called (calls.ts says which). What
 * the module prints is text; what the calls return, and the exported globals
 * after them, are a table. A module may import two functions
 * to print, `console.log` and `console.write` (IMPORTS, and the package's
 * description). A trap ends the run with the standard's name for it, the
 * module's functions it passed and a diagnostic at the instruction, for an
 * engine that says where it was (WebKit names the function alone).
 *
 * `binary` lists the module's bytes, each part linked to its text.
 *
 * Nothing can interrupt a module from outside, so one that never ends is the
 * host's timeout, which restarts this worker (the framework's
 * docs/protocol.md §4.4). Each run has a new instance.
 */
import type { Item, OutputDecl, Position, Range } from "@paidia/protocol";
import { type Diagnostic, serve } from "@paidia/worker";
import { type Call, plan } from "./calls.ts";
import { type Import, loadCompiler, type ModuleInfo, type Problem } from "./compiler.ts";
import { printer, type Stream } from "../print.ts";
import { type Frame, frames, holds, show, showResults, trapMessage } from "./values.ts";

type Print = (stream: Stream, text: string) => void;

const CODE = "application/vnd.playground.code+json";
const TABLE = "application/vnd.playground.table+json";
const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

const diagnostics = (problems: Problem[]): Item => ({
  kind: DIAGNOSTICS,
  data: problems.map((p): Diagnostic => ({ ...p, severity: 1, source: "wasm-tools" })),
});

/** What a module may import, for the message that refuses another. */
const IMPORTS = [
  '  (import "console" "log" (func (param ...)))      prints its arguments, of any number and types, on a line',
  '  (import "console" "write" (func (param i32 i32))) prints text: its offset and length in the memory exported as "memory"',
].join("\n");

/** Why `console.log` and `console.write` cannot be given for this import, or nothing. */
function refuse({ module, name, kind, signature }: Import): string | undefined {
  if (module !== "console" || (name !== "log" && name !== "write") || kind !== "func")
    return `no import "${module}" "${name}" (${kind}) here`;
  if (!signature?.params.every(holds) || signature.results.length > 0)
    return `"console" "${name}" takes no v128 and no exception, and returns nothing`;
  if (name === "write" && !/^i(32 i32|64 i64)$/.test(signature.params.join(" ")))
    return '"console" "write" takes an offset and a length, both i32 (both i64 for a memory of i64)';
  return undefined;
}

interface Given {
  imports: WebAssembly.Imports;
  /** Prints what is left of a character that was not finished. */
  end(): void;
}

function imports(info: ModuleInfo, print: Print, memory: () => unknown): Given {
  // One text decoder for the run: a character may be written in two pieces.
  let decoder = new TextDecoder();
  const end = () => {
    const rest = decoder.decode();
    if (rest) print("stdout", rest);
    decoder = new TextDecoder();
  };
  const log =
    (types: string[]) =>
    (...values: unknown[]) => {
      end();
      print("stdout", `${values.map((v, i) => show(v, types[i] ?? "")).join(" ")}\n`);
    };
  const write = (offset: number | bigint, length: number | bigint) => {
    const held = memory();
    if (!(held instanceof WebAssembly.Memory))
      throw new Error('"console" "write" reads the memory exported as "memory"; none is');
    const unsigned = (value: number | bigint) =>
      typeof value === "number" ? value >>> 0 : Number(BigInt.asUintN(64, value));
    const start = unsigned(offset);
    const size = unsigned(length);
    if (start + size > held.buffer.byteLength)
      throw new Error(
        `"console" "write" got ${size} bytes at ${start}, past the end of the memory`,
      );
    const text = decoder.decode(new Uint8Array(held.buffer, start, size), { stream: true });
    if (text) print("stdout", text);
  };
  // One function for each import: two imports of `log` differ in their types, which
  // JavaScript's numbers do not carry. An engine reads the imports in their order,
  // each once (WebAssembly's JavaScript interface, "read the imports").
  const logs = info.imports
    .filter(({ name }) => name === "log")
    .map(({ signature }) => log(signature?.params ?? []));
  let next = 0;
  return {
    imports: {
      console: {
        get log() {
          return logs[next++] as WebAssembly.ImportValue;
        },
        write,
      },
    },
    end,
  };
}

/** The place in the text of what `frame` was at: none where the engine says no offset. */
function placeOf(info: ModuleInfo, { index, offset }: Frame): Range | undefined {
  const whole = info.functions[index]?.range;
  if (offset === undefined || !whole) return undefined;
  const at = info.code.findLastIndex(([start]) => start <= offset);
  const place = info.code[at]?.[1];
  // Before a function's first instruction (a full stack is found there) the last
  // one that began is another function's.
  const inside = place && place.start.line >= whole.start.line && before(place.start, whole.end);
  return inside && !before(place.start, whole.start) ? place : undefined;
}

const before = (a: Position, b: Position) =>
  a.line < b.line || (a.line === b.line && a.character < b.character);

/** A line of the document as the reader counts: the first `firstLine` are hidden from them. */
const lineName = (line: number, firstLine: number) =>
  line < firstLine ? `line ${line + 1} of the setup` : `line ${line - firstLine + 1}`;

/** What stopped the module: its message, the functions it passed, and where it was. */
function explain(
  error: unknown,
  info: ModuleInfo,
  source: string,
  firstLine: number,
): { text: string; range?: Range } {
  const { message = String(error), stack = "" } = error as Partial<Error>;
  const passed = frames(stack).filter((f) => info.functions[f.index]);
  const lines = passed.map((frame) => {
    const place = placeOf(info, frame);
    const name = info.functions[frame.index]?.name ?? `function ${frame.index}`;
    return `  in ${name}${place ? `, ${lineName(place.start.line, firstLine)}` : ""}`;
  });
  const shown = lines.slice(0, 8);
  // An engine keeps the first few alone, so their number says nothing.
  if (lines.length > shown.length) shown.push("  and more");

  const [innermost] = passed;
  const place = innermost && placeOf(info, innermost);
  const range = place ?? (innermost && info.functions[innermost.index]?.range);
  const instruction = place
    ? (/^[^\s()]*/.exec(
        source.split("\n")[place.start.line]?.slice(place.start.character) ?? "",
      )?.[0] ?? "")
    : "";
  const exhausted = error instanceof RangeError || /recursion|call stack/i.test(message);
  const said =
    typeof WebAssembly.Exception === "function" && error instanceof WebAssembly.Exception
      ? "error: an exception that nothing catches"
      : error instanceof WebAssembly.RuntimeError || exhausted
        ? `trap: ${trapMessage(message, instruction)}`
        : `error: ${message}`;
  return { text: [said, ...shown, ""].join("\n"), ...(range ? { range } : {}) };
}

/** Runs the module; whether it ended without an error, and what else to show. */
function execute(
  source: string,
  firstLine: number,
  binary: Uint8Array,
  info: ModuleInfo,
  argv: string[],
  print: Print,
): { status: "ok" | "error"; items: Item[] } {
  /** `[what, its type, its value]` of each result and exported global. */
  const values: string[][] = [];
  const table = (): Item[] =>
    values.length > 0
      ? [{ kind: TABLE, data: { columns: ["Export", "Type", "Value"], rows: values } }]
      : [];
  const failed = (
    text: string,
    range?: Range,
    message = text.split("\n", 1)[0]?.replace(/^\w+: /, "") ?? "",
  ): { status: "error"; items: Item[] } => {
    print("stderr", text);
    return {
      status: "error",
      items: [...table(), ...(range ? [diagnostics([{ range, message }])] : [])],
    };
  };

  for (const wanted of info.imports) {
    const why = refuse(wanted);
    if (why)
      return failed(
        `error: ${why}. A module here can import:\n${IMPORTS}\n`,
        wanted.range,
        `${why}. A module here can import "console" "log" and "console" "write"`,
      );
  }
  let calls: Call[];
  try {
    calls = plan(info.exports, argv);
  } catch (error) {
    return failed(`error: ${(error as Error).message}\n`);
  }

  let module: WebAssembly.Module;
  try {
    module = new WebAssembly.Module(binary as BufferSource);
  } catch (error) {
    // wasm-tools found it valid: the browser lacks what it uses.
    return failed(
      `error: the module is valid, but this browser cannot run it: ${(error as Error).message}\n`,
    );
  }

  let printed = false;
  const say: Print = (stream, text) => {
    printed = true;
    print(stream, text);
  };
  let instance: WebAssembly.Instance | undefined;
  const given = imports(info, say, () => {
    // During `start` there is no instance yet, so no exported memory to read.
    if (!instance)
      throw new Error(
        '"console" "write" cannot read the memory while the start function runs: export it as "main" instead',
      );
    return instance.exports["memory"];
  });
  try {
    instance = new WebAssembly.Instance(module, given.imports);
    for (const { name, args, shown, results, skipped } of calls) {
      if (skipped) {
        values.push([shown, results.join(" "), skipped]);
        continue;
      }
      const result = (instance.exports[name] as (...args: unknown[]) => unknown)(...args);
      if (results.length > 0) values.push([shown, results.join(" "), showResults(result, results)]);
    }
    for (const { name, global } of info.exports)
      if (global !== undefined) {
        const held = instance.exports[name] as WebAssembly.Global;
        values.push([
          name,
          global,
          holds(global) ? show(held.value, global) : "only a module can read it",
        ]);
      }
    given.end();
  } catch (error) {
    given.end();
    const { text, range } = explain(error, info, source, firstLine);
    return failed(text, range);
  }
  if (!printed && values.length === 0)
    print("stdout", "The module ran. It printed nothing and returned nothing.\n");
  return { status: "ok", items: table() };
}

async function start(outputs: OutputDecl[]) {
  const compiler = await loadCompiler();
  serve({
    name: "wat",
    outputs,
    produce: {
      run: ({ document, firstLine, argv, emit }) => {
        const { diagnostics: problems, module } = compiler.analyse(document.text);
        if (!module) return { status: "error", items: [diagnostics(problems)] };

        const { print, flush } = printer(emit);
        const result = execute(
          document.text,
          firstLine,
          compiler.binary(),
          module,
          argv ?? [],
          print,
        );
        flush();
        return result;
      },

      binary: ({ document }) => {
        const { diagnostics: problems, listing } = compiler.list(document.text);
        if (!listing) return { status: "error", items: [diagnostics(problems)] };
        const { text, mappings } = listing;
        return { status: "ok", items: [{ kind: CODE, data: { language: "wat", text, mappings } }] };
      },
    },
  });
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<{ outputs: OutputDecl[] }>)
    .then(({ outputs }) => start(outputs)),
);
