/**
 * The run worker of the Gleam package: serves the `run` output, and the
 * `javascript` and `erlang` outputs (what the compiler generates). Gleam's
 * compiler (compiler/, WebAssembly) compiles the program to JavaScript, which
 * the worker runs by importing it from a blob: URL, so the package needs policy
 * `wasm`, not `eval`.
 *
 * The program's imports are pointed at the standard library bundled at build
 * time (`stdlib.mjs`, stdlib.ts): a blob: URL has no neighbours, so each import
 * the compiler wrote (`../gleam_stdlib/gleam/io.mjs`, `./gleam.mjs`) becomes a
 * one-line module that re-exports a namespace of that bundle.
 *
 * Output: `io.print` writes to `process.stdout` where there is one, and `io.println`,
 * `io.print_error` and `echo` to the console; the worker puts a `process` with
 * `stdout` and `stderr` in place for the run, and replaces the console's methods.
 * `stdout` and `stderr` stream as `text/x-ansi`. A run calls `main` of a freshly
 * imported module. A panic, a failed `let assert` or `todo` ends with status
 * `error` and a line naming it; a program with a compile error does not run: the
 * status is `error`, with the diagnostics. A program that never ends is the host's
 * timeout, which restarts the worker (the framework's docs/protocol.md §4.4).
 */
import type { Item } from "@paidia/protocol";
import { type Diagnostic, serve } from "@paidia/worker";
import { inTurn } from "../in-turn.ts";
import { type Analysis, createCompiler } from "./compiler.ts";

type Stream = "stdout" | "stderr";
type Print = (stream: Stream, text: string) => void;

const CODE = "application/vnd.playground.code+json";
const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

const world = (
  globalThis as unknown as {
    playground: {
      url(path: string): string;
      starting(promise: PromiseLike<unknown>): void;
      node?: { getBuiltinModule(id: string): unknown };
    };
  }
).playground;

/**
 * Under the conformance kit's Node world (the framework's docs/protocol.md §3.1), never in a
 * browser: Node cannot import a blob: URL, nor `import()` from this script, so
 * a module goes through a file and the main context's loader.
 */
function findNode() {
  const getBuiltinModule = world.node?.getBuiltinModule;
  const fs = getBuiltinModule?.("node:fs") as typeof import("node:fs") | undefined;
  const vm = getBuiltinModule?.("node:vm") as typeof import("node:vm") | undefined;
  const os = getBuiltinModule?.("node:os") as typeof import("node:os") | undefined;
  if (!fs || !vm || !os) return null;
  const load = vm.runInThisContext("(url) => import(url)", {
    importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
  }) as (url: string) => Promise<Record<string, unknown>>;
  return { fs, load, directory: fs.mkdtempSync(`${os.tmpdir()}/playground-gleam-`) };
}
const node = findNode();

async function importUrl(url: string): Promise<Record<string, unknown>> {
  return node
    ? node.load(url)
    : ((await import(/* @vite-ignore */ url)) as Record<string, unknown>);
}

let modules = 0;
/** A module made of `text`: its URL, and what removes it. */
function makeModule(text: string): { url: string; dispose(): void } {
  if (node) {
    const path = `${node.directory}/m${++modules}.mjs`;
    node.fs.writeFileSync(path, text);
    return { url: `file://${path}`, dispose: () => node.fs.rmSync(path, { force: true }) };
  }
  const url = URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
  return { url, dispose: () => URL.revokeObjectURL(url) };
}

type Namespace = Record<string, unknown>;

/** The bundled library, imported once; and the shims over its namespaces. */
const library = {
  url: world.url("stdlib.mjs"),
  namespaces: undefined as Record<string, Namespace> | undefined,
  shims: new Map<string, string>(),
};

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** The module the compiler's import of `specifier` means: a re-export of the bundle's namespace. */
function shim(specifier: string): string {
  // `./gleam.mjs` is the prelude; the library's modules are `../gleam_stdlib/<module>.mjs`.
  const module = /^\.\/gleam\.mjs$/.test(specifier)
    ? "prelude"
    : /^\.\.\/gleam_stdlib\/(.+)\.mjs$/.exec(specifier)?.[1];
  const name = module === undefined ? undefined : `m_${module.replace(/\W/g, "_")}`;
  const namespace = name === undefined ? undefined : library.namespaces?.[name];
  if (name === undefined || namespace === undefined)
    throw new Error(`The program imports ${specifier}, which does not exist.`);
  let url = library.shims.get(name);
  if (url === undefined) {
    const names = Object.keys(namespace).filter((n) => IDENTIFIER.test(n));
    url = makeModule(
      `import { ${name} as namespace } from ${JSON.stringify(library.url)};\nexport const { ${names.join(", ")} } = namespace;\n`,
    ).url;
    library.shims.set(name, url);
  }
  return url;
}

/** `js` with each import pointed at the library. */
function link(js: string): string {
  return js.replace(
    /^(import\b[^;"]*?\bfrom\s+)"([^"]+)"/gm,
    (_, head: string, specifier: string) => `${head}${JSON.stringify(shim(specifier))}`,
  );
}

/** Replaces `property` of `object`; answers what puts it back. */
function replace(object: object, property: string, value: unknown): () => void {
  const before = Object.getOwnPropertyDescriptor(object, property);
  Object.defineProperty(object, property, { value, configurable: true, writable: true });
  return () => {
    if (before) Object.defineProperty(object, property, before);
    else Reflect.deleteProperty(object, property);
  };
}

/** The console and `process`, as the program prints through them; answers what puts them back. */
function capture(print: Print): () => void {
  const text = (args: unknown[]) =>
    `${args.map((a) => (typeof a === "string" ? a : String(a))).join(" ")}\n`;
  const restore: (() => void)[] = [];
  const scope = globalThis as unknown as { console: object };
  const out = (stream: Stream) => (args: unknown[]) => print(stream, text(args));
  for (const [method, stream] of [
    ["log", "stdout"],
    ["info", "stdout"],
    ["debug", "stdout"],
    ["warn", "stderr"],
    ["error", "stderr"],
  ] as const) {
    const write = out(stream);
    restore.push(replace(scope.console, method, (...args: unknown[]) => write(args)));
  }
  const stream = (name: Stream) => ({ write: (chunk: unknown) => print(name, String(chunk)) });
  restore.push(
    replace(globalThis, "process", { stdout: stream("stdout"), stderr: stream("stderr") }),
  );
  return () => {
    for (const undo of restore.reverse()) undo();
  };
}

interface GleamError {
  gleam_error?: string;
  message?: string;
  module?: string;
  function?: string;
  file?: string;
  line?: number;
}

/** How the program's failure reads: Gleam's own errors name their kind and place. */
function explain(failure: unknown): string {
  if (typeof failure === "object" && failure !== null) {
    const e = failure as GleamError & { name?: string };
    if (e.gleam_error)
      return `error: ${e.gleam_error}\n${e.message ?? ""}${
        e.module
          ? `\n  at ${e.module}.${e.function ?? "?"} (${e.file ?? "?"}:${e.line ?? "?"})`
          : ""
      }\n`;
    return `error: ${e.name ?? "Error"}\n${e.message ?? String(failure)}\n`;
  }
  return `error: ${String(failure)}\n`;
}

/** One program at a time: they print through the worker's one `console`. */
const turn = inTurn();

/** Runs the compiled program; whether `main` returned. */
async function execute(js: string, print: Print): Promise<boolean> {
  // The library is imported once, on the first run (it prints nothing).
  library.namespaces ??= (await importUrl(library.url)) as Record<string, Namespace>;
  let program: { url: string; dispose(): void } | undefined;
  const restore = capture(print);
  try {
    program = makeModule(link(js));
    const module = await importUrl(program.url);
    if (typeof module["main"] !== "function") {
      print("stderr", "error: the program has no `pub fn main()` to run.\n");
      return false;
    }
    (module["main"] as () => unknown)();
    return true;
  } catch (failure) {
    print("stderr", explain(failure));
    return false;
  } finally {
    restore();
    program?.dispose();
  }
}

const diagnosticsItem = (analysis: Analysis): Item => ({
  kind: DIAGNOSTICS,
  data: analysis.diagnostics.map((d): Diagnostic => ({ ...d, source: "gleam" })),
});

const OUTPUTS = [
  {
    id: "run",
    title: "Output",
    triggers: ["run"],
    kinds: ["text/x-ansi", DIAGNOSTICS],
    timeoutMs: 20000,
  },
  {
    id: "javascript",
    title: "JavaScript",
    triggers: ["change"],
    kinds: [CODE, DIAGNOSTICS],
  },
  {
    id: "erlang",
    title: "Erlang",
    triggers: ["change"],
    kinds: [CODE, DIAGNOSTICS],
  },
] as const;

world.starting(
  createCompiler().then(async (compiler) => {
    // Node says once that its loader is experimental: before any run.
    await node?.load("data:text/javascript,");
    await new Promise((resolve) => setTimeout(resolve, 0));

    const generated =
      (target: "javascript" | "erlang") =>
      ({ document }: { document: { text: string } }) =>
        compiler.use((c) => {
          const analysis = c.analyse(document.text, target);
          if (!analysis.ok || analysis.code === undefined)
            return { status: "error" as const, items: [diagnosticsItem(analysis)] };
          return {
            status: "ok" as const,
            items: [{ kind: CODE, data: { language: target, text: analysis.code } }],
          };
        });

    serve({
      name: "gleam",
      outputs: OUTPUTS as never,
      produce: {
        run: async ({ document, emit, signal }) => {
          const analysis = await compiler.use((c) => c.analyse(document.text, "javascript"));
          if (!analysis.ok || analysis.code === undefined)
            return { status: "error", items: [diagnosticsItem(analysis)] };

          let pending: { stream: Stream; text: string } | undefined;
          let flushed = performance.now();
          const flush = () => {
            if (pending === undefined) return;
            const item: Item = { kind: "text/x-ansi", data: pending };
            pending = undefined;
            flushed = performance.now();
            emit([item]);
          };
          const print: Print = (stream, text) => {
            if (pending !== undefined && pending.stream !== stream) flush();
            pending = { stream, text: (pending?.text ?? "") + text };
            if (performance.now() - flushed > 40) flush();
          };
          const { code } = analysis;
          const ok = await turn(signal, () => execute(code, print));
          flush();
          return ok ? "ok" : "error";
        },
        javascript: generated("javascript"),
        erlang: generated("erlang"),
      },
    });
  }),
);
