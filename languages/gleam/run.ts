/**
 * The run worker of the Gleam package: serves the `run` output, `check` (the page's tests, verdicts.ts),
 * and the `javascript` and `erlang` outputs (what the compiler generates). Gleam's
 * compiler (compiler/, WebAssembly) compiles the program to JavaScript, which
 * the worker runs by importing it from a blob: URL, so the package needs policy
 * `wasm`, not `eval`.
 *
 * The program's imports are pointed at the standard library, bundled at build
 * time (`stdlib.mjs`, stdlib.ts), and at the libraries a site added (link.ts).
 *
 * Output: `io.print` writes to `process.stdout` where there is one, and `io.println`,
 * `io.print_error` and `echo` to the console; the worker puts a `process` with
 * `stdout` and `stderr` in place for the run, and replaces the console's methods.
 * `stdout` and `stderr` stream as `text/x-ansi`. A run calls `main` of a freshly
 * imported module, and waits for the promise that it may give back. A panic, a failed `assert` or `todo` ends with status
 * `error`, the words that `check` has for it, its place, and a mark there. The compiler's warnings come first,
 * on stderr, and as marks; a program with a compile error does not run: the
 * status is `error`, with the diagnostics. A program that never ends is the host's
 * timeout, which restarts the worker (the framework's docs/protocol.md §4.4).
 */
import type { Item } from "@paidia/protocol";
import { type Diagnostic, serve, type Server } from "@paidia/worker";
import { type Analysis, createCompiler, type Problem } from "./compiler.ts";
import { createLinker, exportName, type Made, type Namespace } from "./link.ts";
import { loadSite, type Site } from "./packages.ts";
import { words } from "../checks.ts";
import { check, explain, lineIn, markOf, reason } from "./verdicts.ts";

type Stream = "stdout" | "stderr";
type Print = (stream: Stream, text: string) => void;

const CODE = "application/vnd.playground.code+json";
const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

/**
 * Under the conformance kit's Node world (the framework's docs/protocol.md §3.1), never in a
 * browser: Node cannot import a blob: URL, nor `import()` from this script, so
 * a module goes through a file and the main context's loader.
 */
function findNode() {
  const getBuiltinModule = self.playground.node?.getBuiltinModule;
  const fs = getBuiltinModule?.("node:fs") as typeof import("node:fs") | undefined;
  const vm = getBuiltinModule?.("node:vm") as typeof import("node:vm") | undefined;
  const os = getBuiltinModule?.("node:os") as typeof import("node:os") | undefined;
  if (!fs || !vm || !os) return null;
  const load = vm.runInThisContext("(url) => import(url)", {
    importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
  }) as (url: string) => Promise<Namespace>;
  return { fs, load, directory: fs.mkdtempSync(`${os.tmpdir()}/playground-gleam-`) };
}
const node = findNode();

async function importUrl(url: string): Promise<Namespace> {
  return node ? node.load(url) : ((await import(/* @vite-ignore */ url)) as Namespace);
}

let modules = 0;
/** A module made of `text`: its URL, and what removes it. */
function makeModule(text: string): Made {
  if (node) {
    const path = `${node.directory}/m${++modules}.mjs`;
    node.fs.writeFileSync(path, text);
    return { url: `file://${path}`, dispose: () => node.fs.rmSync(path, { force: true }) };
  }
  const url = URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
  return { url, dispose: () => URL.revokeObjectURL(url) };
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

type Link = ReturnType<typeof createLinker>;

/** Runs the compiled program; what it threw, if it did. */
async function execute(js: string, link: Link, print: Print): Promise<{ error: unknown } | null> {
  let program: Awaited<ReturnType<Link>> | undefined;
  const restore = capture(print);
  try {
    program = await link(js);
    const module = await program.module;
    if (typeof module["main"] !== "function")
      return { error: "the program has no `pub fn main()` to run." };
    await (module["main"] as () => unknown)();
    return null;
  } catch (error) {
    return { error };
  } finally {
    restore();
    program?.dispose();
  }
}

const diagnosticsItem = (
  { diagnostics }: Pick<Analysis, "diagnostics">,
  { explain }: Site,
): Item => ({
  kind: DIAGNOSTICS,
  data: diagnostics.map(
    (d): Diagnostic => ({ ...d, message: explain(d.message), source: "gleam" }),
  ),
});

serve(
  loadSite().then(async (site): Promise<Server> => {
    const compiler = await createCompiler(site.packages);
    const standard = self.playground.url("stdlib.mjs");
    const link = createLinker({
      make: makeModule,
      load: importUrl,
      standard,
      bundle: site.javascript,
    });
    // Node says once that its loader is experimental: before any run.
    await node?.load("data:text/javascript,");
    await new Promise((resolve) => setTimeout(resolve, 0));

    /** Gleam's own `string.inspect`. */
    const inspector = async () => {
      const strings = (await importUrl(standard))[exportName("gleam/string.mjs")];
      return (strings as { inspect(value: unknown): string }).inspect;
    };

    const generated =
      (target: "javascript" | "erlang") =>
      ({ document }: { document: { text: string } }) =>
        compiler.use((c) => {
          const analysis = c.analyse(document.text, target);
          if (!analysis.ok || analysis.code === undefined)
            return { status: "error" as const, items: [diagnosticsItem(analysis, site)] };
          return {
            status: "ok" as const,
            items: [{ kind: CODE, data: { language: target, text: analysis.code } }],
          };
        });

    return {
      name: "gleam",
      produce: {
        run: async ({ document, print, signal }) => {
          const analysis = await compiler.use((c) => c.analyse(document.text, "javascript"));
          if (!analysis.ok || analysis.code === undefined)
            return { status: "error", items: [diagnosticsItem(analysis, site)] };

          // As `gleam run` prints them first; those of the hidden lines are the page's.
          const warnings = analysis.diagnostics.filter(
            ({ range: { start } }) =>
              start.line >= document.firstLine &&
              start.line < document.text.slice(0, document.codeEnd).split("\n").length,
          );
          for (const { range, message } of warnings)
            print(
              "stderr",
              `${lineIn(range.start.line + 1, document)}:${range.start.character + 1}: warning: ${site.explain(message)}\n`,
            );
          const failure = await execute(analysis.code, link, print);
          const marks: Problem[] = [...warnings];
          if (failure && !signal.aborted) {
            const { error } = failure;
            const why = words(reason(error, new Map([["main", document.text]]), await inspector()));
            print("stderr", explain(error, document, why));
            const mark = markOf(error, document, why);
            if (mark) marks.push(mark as Problem);
          }
          return {
            status: failure ? "error" : "ok",
            items: marks.length > 0 ? [diagnosticsItem({ diagnostics: marks }, site)] : [],
          };
        },
        check: async (ctx) => {
          const show = await inspector();
          return check(ctx, {
            analyse: (program, tests) =>
              compiler.use((c) => c.analyse(program, "javascript", tests)),
            diagnostics: (diagnostics) => diagnosticsItem({ diagnostics }, site),
            explain: site.explain,
            async load(program, tests, use) {
              const restore = capture(() => {});
              let linked: Awaited<ReturnType<Link>> | undefined;
              try {
                linked = await link(program, tests);
                await use(await linked.module);
              } finally {
                restore();
                linked?.dispose();
              }
            },
            show,
          });
        },
        javascript: generated("javascript"),
        erlang: generated("erlang"),
      },
    };
  }),
);
