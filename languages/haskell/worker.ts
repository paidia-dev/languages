/**
 * The Haskell package's one worker: GHC 9.14 compiled to WebAssembly (the GHC
 * API, linked by `dyld.mjs`, plus a small driver module) behind the host's
 * JSON-RPC. It serves `run` (compile the module and run its `main` in GHC's
 * bytecode interpreter), `check` (the page's tests, ./page-tests.ts),
 * diagnostics while typing (the same driver with `-fno-code`), hover (the type
 * at a position) and completion (the names in scope, with their types, also in
 * a program that is being written: ./completing.ts). A classic worker (a module
 * worker made from a blob: URL does not start in Chromium inside the frame's
 * opaque origin) that loads the compiler in the background and holds readiness
 * until it is up (`playground.starting`).
 *
 * The driver (./driver/Playground.hs) is `myMain(libdir, file)`, which answers an
 * object of async functions (`Driver` below). Those that take a program write
 * it to `file` in `HOME`, where the files beside the code are (docs/plan.md L91), load it with GHC's arguments, and run its `main` or
 * answer from the typechecked module. GHC's messages come out of its stderr,
 * one JSON object per line under `-fdiagnostics-as-json`. One GHC session serves
 * every request, one at a time (`alone` below): the compiler is not reentrant,
 * and all programs share one `stdin`, `stdout` and `stderr`.
 *
 * Stop (docs/plan.md L63) raises `UserInterrupt` in the run, as Ctrl-C does in
 * a native program, while GHC compiles, the program computes or it waits; the
 * request is answered once nothing of the program is left. `-C0` (below) gives
 * the worker's messages a turn every 15 ms while Haskell computes. A program
 * that ends for no exception leaves the request unanswered, and the host
 * restarts the worker. Nothing here may throw into the runtime: a JavaScript
 * exception in a system call unwinds GHC's scheduler, which cannot be entered
 * again afterwards.
 *
 * Template Haskell splices run whenever GHC typechecks the module, so also
 * while typing (diagnostics, hover, completion), inside the sandbox's
 * interpreter: no network and an in-memory file system, but a splice that
 * does not end blocks the worker until a `run` behind it is stopped or times
 * out, and the host restarts the worker.
 *
 * File system: `rootfs.json` and `rootfs.pack` give GHC's libraries and
 * interface files (./rootfs.ts); each library's bytes stay in its own file
 * and are compiled straight from it.
 */
import type { Diagnostic, Item } from "@paidia/protocol";
import { type CompletionItem, serve, type TextDocument } from "@paidia/worker";
import { fileAt } from "../beside.ts";
import { Checks, Report, secret } from "../checks.ts";
import { withoutInput } from "../ended.ts";
import { available } from "../libraries.ts";
import { placeOf } from "../own-names.ts";
import { atCursor, header, without, wordAt } from "./completing.ts";
import {
  advised,
  diagnosticsOf,
  type GhcDiagnostic,
  lineMessage,
  ofDocument,
  plain,
  programError,
  toCharacter,
  textMessages,
  toColumn,
} from "./messages.ts";
import { FLAGS as TEST_FLAGS, ofCode, ofTests, TESTS, testFiles, thrown } from "./page-tests.ts";

const LIBDIR = "/tmp/hslib/lib";
/** The directory of the reader's program (`playground_home` in the driver). */
const HOME = "/tmp/code";
const FLAGS = ["-fdiagnostics-as-json", "-fdiagnostics-color=never"];
/** The package's language and extensions (the engine's arguments), for every compile. */
let options: string[] = [];
/** What a program can import, in a sentence. */
let there = "";
/** The document's file, by the name that GHC's messages give it (`fileName` of the package's engine; native checks use it too). */
let fileName = "Main.hs";

interface RootIndex {
  libs: Record<string, string>;
  files: { path: string; offset: number; length: number }[];
}

interface Shim {
  File: new (data: Uint8Array) => unknown;
  Directory: new (contents: Map<string, unknown>) => { contents: Map<string, unknown> };
  PreopenDirectory: new (name: string, contents: Map<string, unknown>) => unknown;
}
interface Ghc extends Shim {
  ConsoleStdout: {
    new (write: (bytes: Uint8Array) => void): unknown;
    lineBuffered: (write: (text: string) => void) => unknown;
  };
  /** The system calls. */
  WASI: { prototype: Wasi };
  DyLDBrowserHost: new (options: {
    rootfs: unknown;
    stdout: (text: string) => void;
    stderr: (text: string) => void;
  }) => {
    fetchWasm(path: string): Promise<Response>;
  };
  main(options: {
    rpc: unknown;
    searchDirs: string[];
    mainSoPath: string;
    args: string[];
    isIserv: boolean;
  }): Promise<Linker>;
}
interface Wasi {
  wasiImport: {
    fd_close(fd: number): number;
    fd_read(fd: number, vectors: number, count: number, got: number): number;
  };
  initialize(instance: unknown): void;
}
interface Linker {
  exportFuncs: { myMain(libdir: string, file: string): Promise<Driver> };
  /** Loads libraries, for GHC as well. */
  loadDLLs(paths: string): Promise<void>;
}
/**
 * The driver's functions (languages/haskell/driver/Playground.hs), all async
 * and, but for `stop`, not to be called at once. Lines and columns count from 0.
 */
interface Driver {
  /** `argv` has a NUL after each argument. */
  run(ghcArgs: string, source: string, argv: string): Promise<void>;
  /** Compile, run nothing. */
  compile(ghcArgs: string, source: string): Promise<void>;
  /** Markdown: the type at a position, or "". */
  hover(ghcArgs: string, source: string, line: number, column: number): Promise<string>;
  /** A JSON array of `[file, name, line, column]`; the column is -1 where only the line is known. */
  define(ghcArgs: string, source: string, line: number, column: number): Promise<string>;
  /** A JSON array of `{ label, kind, detail?, after }` (`Named` below). */
  complete(ghcArgs: string, source: string, line: number, column: number): Promise<string>;
  /** Ends the `run` or `compile` under way. */
  stop(): Promise<void>;
  /** Runs the finalizers a program left. */
  tidy(): Promise<void>;
}

/** One request's view of GHC's output: text as it is written. */
interface Sink {
  stdout(text: string): void;
  stderr(text: string): void;
}
let sink: Sink | undefined;
/** Writes a file into the file system that GHC and the programs see. */
let write: (path: string, data: Uint8Array) => void = () => {};
/** What the program's standard input still has, and who hears of a read at its end. */
interface Input {
  left: Uint8Array;
  atEnd(): void;
}
const NOTHING: Input = { left: new Uint8Array(), atEnd: () => {} };
let input = NOTHING;
/** `fd_read` of the standard input. */
function readInput({ buffer }: WebAssembly.Memory, vectors: number, count: number, got: number) {
  if (input.left.length === 0) input.atEnd();
  const view = new DataView(buffer);
  let read = 0;
  for (let i = 0; i < count; i++) {
    const part = input.left.subarray(0, view.getUint32(vectors + 8 * i + 4, true));
    new Uint8Array(buffer, view.getUint32(vectors + 8 * i, true)).set(part);
    input.left = input.left.subarray(part.length);
    read += part.length;
  }
  view.setUint32(got, read, true);
  return 0;
}
/** Makes `HOME` anew, with the files beside the code alone. */
let furnish: (files: TextDocument["files"]) => void = () => {};
/** The libraries the linker is loading, if any. */
let loading: Promise<unknown> | undefined;

async function start(): Promise<Driver> {
  // The compiler's files, then the packages' laid over them (rootfs.nix).
  const part = (name: string) =>
    Promise.all([
      fetch(`${name}.json`).then((r) => r.json() as Promise<RootIndex>),
      fetch(`${name}.pack`).then((r) => r.arrayBuffer()),
    ]);
  const [ghc, [index, pack], [packagesIndex, packagesPack], ghcOptions] = await Promise.all([
    import(/* @vite-ignore */ self.playground.url("ghc.mjs")) as Promise<Ghc>,
    part("rootfs"),
    part("packages"),
    fetch("ghc-options.json").then(
      (r) => r.json() as Promise<{ flags?: unknown; fileName?: unknown; libraries: string[] }>,
    ),
  ]);
  options = Array.isArray(ghcOptions.flags)
    ? ghcOptions.flags.filter((f): f is string => typeof f === "string" && /^-X\w+$/.test(f))
    : [];
  if (typeof ghcOptions.fileName === "string" && /^[\w.-]+\.l?hs$/.test(ghcOptions.fileName))
    fileName = ghcOptions.fileName;
  const added = available(ghcOptions.libraries.map((name) => ({ name, modules: [name] })));
  there = `This playground has ${added === "" ? "the packages that come with GHC, and no other" : `${added}, besides the packages that come with GHC`}.`;

  // The file system: the packed files (views of one buffer), and an empty
  // placeholder for each library, which the host below serves from its file.
  const root = new Map<string, unknown>();
  const put = (path: string, data: Uint8Array) => {
    const parts = path.split("/").filter(Boolean);
    let dir = root;
    for (const part of parts.slice(0, -1)) {
      let next = dir.get(part) as { contents: Map<string, unknown> } | undefined;
      if (next === undefined) {
        next = new ghc.Directory(new Map());
        dir.set(part, next);
      }
      dir = next.contents;
    }
    dir.set(parts.at(-1) as string, new ghc.File(data));
  };
  write = put;
  const encoder = new TextEncoder();
  furnish = (files) => {
    const [parent, name] = HOME.split("/").filter(Boolean) as [string, string];
    const { contents } = root.get(parent) as { contents: Map<string, unknown> };
    contents.set(name, new ghc.Directory(new Map()));
    for (const file of files) put(`${HOME}/${file.name}`, encoder.encode(file.text));
  };
  const libraries = new Map<string, Blob>();
  for (const [part, data] of [
    [index, pack],
    [packagesIndex, packagesPack],
  ] as const) {
    for (const f of part.files) put(f.path, new Uint8Array(data, f.offset, f.length));
    for (const [path, file] of Object.entries(part.libs)) {
      put(path, new Uint8Array());
      libraries.set(path, await (await fetch(file)).blob());
    }
  }

  // The linker gives GHC's stdout and stderr to the shim as `lineBuffered`,
  // which holds back the last line until a newline comes: a program's
  // `putStr "x"` would appear in the next run's output. Pass the text on as
  // it is written instead, and half a character no further than its own run.
  ghc.ConsoleStdout.lineBuffered = (write) => {
    let decoder = new TextDecoder();
    let decoded = sink;
    return new ghc.ConsoleStdout((bytes) => {
      if (decoded !== sink) decoder = new TextDecoder();
      decoded = sink;
      write(decoder.decode(bytes, { stream: true }));
    });
  };
  // Every program has the same stdin, stdout and stderr: one that closes its handle, as
  // `getContents` does at the end, leaves the file open for the next (`renewal` in the driver).
  // And stdin is the run's input.
  const { initialize } = ghc.WASI.prototype;
  ghc.WASI.prototype.initialize = function (instance) {
    const { fd_close, fd_read } = this.wasiImport;
    const { memory } = (instance as { exports: { memory: WebAssembly.Memory } }).exports;
    this.wasiImport.fd_read = (fd, vectors, count, got) =>
      fd === 0 ? readInput(memory, vectors, count, got) : fd_read(fd, vectors, count, got);
    this.wasiImport.fd_close = (fd) => (fd <= 2 ? 0 : fd_close(fd));
    initialize.call(this, instance);
  };
  const rpc = new ghc.DyLDBrowserHost({
    rootfs: new ghc.PreopenDirectory("/", root),
    stdout: (text) => sink?.stdout(text),
    stderr: (text) => sink?.stderr(text),
  });
  rpc.fetchWasm = async (path) => {
    // A package's entry names its library directory as `${pkgroot}/../lib/…`.
    const blob = libraries.get(new URL(path, "file:///").pathname);
    if (blob === undefined) throw new Error(`no library ${path}`);
    return new Response(blob, { headers: { "Content-Type": "application/wasm" } });
  };

  const ghcLib = Object.keys(index.libs).find((p) => p.startsWith(`${LIBDIR}/`));
  if (ghcLib === undefined) throw new Error("the package has no GHC libraries");
  const dyld = await ghc.main({
    rpc,
    searchDirs: ["/tmp/clib", ghcLib.slice(0, ghcLib.lastIndexOf("/"))],
    mainSoPath: "/tmp/libplayground.so",
    // -C0: threads take turns wherever they can. One of them is the runtime's own, which goes back
    // to JavaScript after 15 ms, so that a program that computes still hears Stop.
    args: ["libplayground.so", "+RTS", "-c", "-C0", "-RTS"],
    isIserv: false,
  });
  // A load goes on when GHC is stopped: `ghc` below waits for it.
  const load = dyld.loadDLLs.bind(dyld);
  dyld.loadDLLs = async (paths) => {
    const mine = load(paths);
    loading = mine;
    try {
      await mine;
    } finally {
      if (loading === mine) loading = undefined;
    }
  };
  return dyld.exportFuncs.myMain(LIBDIR, fileName);
}

const driver = start();
// Not ready before GHC is up; unavailable if it does not start.
self.playground.starting(driver);

let last: Promise<unknown> = Promise.resolve();
/** Calls GHC once the calls before are over. The outputs wait for each other in `serve` already. */
function alone<T>(call: () => Promise<T>): Promise<T> {
  const mine = last.then(call);
  last = mine.catch(() => {});
  return mine;
}
/** For a call that nobody stops. */
const never = new AbortController().signal;

/** Whether a program ran since the last `tidy`. */
let untidy = false;
/** Before the next call, or when nothing waits: with no `sink`, nobody sees what finalizers print. */
async function tidy(api: Driver): Promise<void> {
  if (!untidy) return;
  untidy = false;
  await api.tidy();
}

interface Outcome {
  ok: boolean;
  /** GHC's diagnostics. */
  diagnostics: GhcDiagnostic[];
  /** Why the driver stopped, when it threw something other than a compile error. */
  failure: string | undefined;
  /** What the driver's function answered. */
  value: unknown;
}

/**
 * Call the driver (`call`) on `text` with GHC's flags `args`, beside `files`,
 * giving stdout text to `onOut` and stderr lines to `onErr`, which must not throw.
 * Once `signal` is aborted they get nothing more, and the outcome is of no use.
 */
function ghc(
  args: string[],
  text: string,
  files: TextDocument["files"],
  onOut: (line: string) => void,
  onErr: (line: string) => void,
  call: (api: Driver, flags: string, text: string) => Promise<unknown>,
  signal: AbortSignal = never,
): Promise<Outcome> {
  return alone(async () => {
    const api = await driver;
    await tidy(api);
    signal.throwIfAborted();
    let over = false;
    const stop = async () => {
      while (!over) {
        // It does nothing where the driver has not begun the call, and fails where the call ends first.
        await api.stop().catch(() => {});
        // A timer, as the call goes on only when JavaScript is idle.
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
    };
    signal.addEventListener("abort", stop, { once: true });
    const diagnostics: GhcDiagnostic[] = [];
    // stderr arrives in pieces; GHC's messages are whole lines.
    let partial = "";
    const others: string[] = [];
    const source = [text, ...files.flatMap((file) => [file.name, file.text])].join("\n");
    const line = (l: string) => {
      const parsed = lineMessage(l, source);
      if (parsed === undefined) {
        others.push(l);
        onErr(l);
      } else diagnostics.push({ ...parsed, message: advised(parsed.message, there) });
    };
    sink = {
      stdout: (chunk) => {
        if (!signal.aborted) onOut(chunk);
      },
      stderr: (chunk) => {
        if (signal.aborted) return;
        const lines = (partial + chunk).split("\n");
        partial = lines.pop() ?? "";
        for (const l of lines) line(l);
      },
    };
    let failure: string | undefined;
    let value: unknown;
    try {
      furnish(files.filter(({ name }) => name !== fileName));
      value = await call(api, [...FLAGS, ...options, ...args].join(" "), text);
    } catch (error) {
      failure = String(error instanceof Error ? error.message : error);
    } finally {
      over = true;
      signal.removeEventListener("abort", stop);
      // The linker counts a library as loaded from the start: the next call would use half of one.
      while (loading) await loading.catch(() => {});
      sink = undefined;
      if (partial !== "") line(partial);
    }
    if (failure !== undefined) diagnostics.push(...textMessages(programError(others.join("\n"))));
    const errors = diagnostics.some((d) => d.severity === "error");
    return { ok: failure === undefined && !errors, diagnostics, failure, value };
  });
}

/** The newest version of each document seen by `diagnose`. */
const latest = new Map<string, number>();

/** The column GHC counts (from 0) at an LSP position of `text`. */
function ghcColumn(text: string, position: { line: number; character: number }): number {
  return toColumn(text.split("\n")[position.line] ?? "", position.character);
}

/**
 * A module that is `Main` must define `main`, or GHC stops before it answers;
 * a document being written often does not yet. Add one at the end, so that no
 * position moves.
 */
function withMain(text: string): string {
  const named = /^module\s+(?!Main\b)/m.test(text);
  return named || /^main\b/m.test(text) ? text : `${text}\nmain :: IO ()\nmain = undefined\n`;
}

/** A name in scope, and the qualifiers it has here, "" for none. */
interface Named extends CompletionItem {
  after: string[];
}

/** For the editor's requests: typecheck. */
const CHECKED = ["-fno-code"];

/** How often GHC is asked again without what it refused, before the imports alone. */
const REPAIRS = 5;

/** The names in scope at a place of `text`: none if GHC refuses it, for errors at the lines `at`. */
async function namesAt(
  text: string,
  files: TextDocument["files"],
  line: number,
  character: number,
) {
  const outcome = await ghc(
    CHECKED,
    withMain(text),
    files,
    () => {},
    () => {},
    (api, flags, source) => api.complete(flags, source, line, ghcColumn(text, { line, character })),
  );
  const at = outcome.diagnostics.flatMap(({ severity, span }) =>
    severity === "error" && span ? [span.startLine - 1] : [],
  );
  return { names: JSON.parse(String(outcome.value ?? "[]")) as Named[], at };
}

/** The end of an output that marks places in the code. */
const marked = (status: "ok" | "error", data: Diagnostic[]) => ({
  status,
  items: data.length === 0 ? [] : [{ kind: "application/vnd.playground.diagnostics+json", data }],
});

serve({
  name: "ghc",
  // They share one GHC session, and one `stdin`, `stdout` and `stderr`.
  sideBySide: [],
  diagnose: async (document) => {
    latest.set(document.uri, document.version);
    const outcome = await ghc(
      [...CHECKED, "-Wall"],
      document.text,
      document.files,
      () => {},
      () => {},
      // A newer version that arrived while this one waited its turn makes it pointless.
      (api, flags, text) =>
        latest.get(document.uri) === document.version
          ? // Not `run`: with -fno-code, `Main.main` is still that of the program that ran last.
            api.compile(flags, text)
          : Promise.resolve(),
    );
    if (latest.get(document.uri) !== document.version) return [];
    return ofDocument(outcome.diagnostics, document);
  },
  // The type at a position, from the typechecked module's interface-file tree.
  hover: async (document, position) => {
    const outcome = await ghc(
      CHECKED,
      withMain(document.text),
      document.files,
      () => {},
      () => {},
      (api, flags, text) =>
        api.hover(flags, text, position.line, ghcColumn(document.text, position)),
    );
    return typeof outcome.value === "string" && outcome.value !== "" ? outcome.value : null;
  },
  requests: {
    // Where the module, or one beside it, binds the name; what a library defines has no place here.
    "textDocument/definition": async ({ position }, _, document) => {
      const outcome = await ghc(
        CHECKED,
        withMain(document.text),
        document.files,
        () => {},
        () => {},
        (api, flags, text) =>
          api.define(flags, text, position.line, ghcColumn(document.text, position)),
      );
      const found = JSON.parse(String(outcome.value ?? "[]")) as [string, string, number, number][];
      return found.flatMap(([path, name, line, column]) => {
        const file = path === fileName ? document : fileAt(document, fileName, plain(path));
        const text = file?.text.split("\n")[line];
        if (file === undefined || text === undefined) return [];
        if (column < 0) return [placeOf(file, line, name)];
        const character = toCharacter(text, column);
        const start = { line, character };
        return [
          {
            uri: file.uri,
            range: { start, end: { line, character: character + name.length } },
          },
        ];
      });
    },
  },
  capabilities: { completionProvider: { triggerCharacters: ["."] } },
  // The names in scope there, each with its type; after `M.`, those of `M`.
  completion: async (document, position) => {
    const word = wordAt(document.text, position.line, position.character);
    const { qualifier } = word;
    if (qualifier === undefined) return [];
    let text = atCursor(document.text, word);
    let { names, at } = await namesAt(text, document.files, word.line, word.start);
    for (let i = 1; i <= REPAIRS && names.length === 0; i++) {
      text = (i < REPAIRS && without(text, at)) || header(text);
      ({ names, at } = await namesAt(text, document.files, word.line, word.start));
    }
    const modules = new Set(names.flatMap(({ after }) => after));
    modules.delete("");
    return [
      ...names.flatMap(({ after, ...item }) => (after.includes(qualifier) ? [item] : [])),
      ...(qualifier === "" ? [...modules].map((label) => ({ label, kind: 9 })) : []),
    ];
  },
  produce: {
    // `ghc -c -v0 -Wall`: GHC's own words, unchanged, for texts that quote them.
    compile: async ({ document, signal }) => {
      const outcome = await ghc(
        ["-v0", "-Wall"],
        document.text,
        document.files,
        () => {},
        () => {},
        (api, flags, text) => api.compile(flags, text),
        signal,
      );
      // GHC prints a blank line after each message; `rendered` ends at its last line.
      const text = outcome.diagnostics.map((d) => `${d.rendered ?? `${d.message}\n`}\n`).join("");
      const diagnostics = ofDocument(outcome.diagnostics, document);
      const items: Item[] = [{ kind: "text/plain", data: text }];
      if (diagnostics.length > 0)
        items.push({ kind: "application/vnd.playground.diagnostics+json", data: diagnostics });
      return { status: outcome.ok ? "ok" : "error", items };
    },
    check: async (context) => {
      const { document, tests, signal } = context;
      if (tests === undefined) return "ok";
      const checks = new Checks(context);
      const mark = secret();
      const places: GhcDiagnostic[] = [];
      const failed = (message: string, at: string) => {
        const exception = thrown(message, at);
        if (exception.span) places.push(exception);
        return exception.message;
      };
      const report = new Report(checks, failed, mark);
      const { files, runner } = testFiles(document.text, tests, mark);
      const encoder = new TextEncoder();
      const outcome = await ghc(
        TEST_FLAGS,
        runner,
        document.files,
        // What the program prints is not shown (docs/plan.md L67).
        () => {},
        (line) => report.write(`${line}\n`),
        (api, flags, text) => {
          for (const [path, file] of Object.entries(files)) write(path, encoder.encode(file));
          untidy = true;
          return api.run(flags, text, "");
        },
        signal,
      );
      void alone(async () => tidy(await driver));
      if (signal.aborted) return "error";

      const errors = outcome.diagnostics.filter((d) => d.severity === "error");
      const own = errors.filter(
        (d) => ofCode(d) || document.files.some(({ name }) => name === d.file),
      );
      if (own.length > 0) return marked("error", ofDocument(own, document));
      /** The tests are at fault, not the reader's code. */
      const wrong = (message: string) => {
        checks.add({ name: TESTS, ok: false, message });
        return "error" as const;
      };
      if (errors.length > 0) {
        const said = diagnosticsOf(errors, tests).map(({ range, message }, i) =>
          ofTests(errors[i] as GhcDiagnostic)
            ? `line ${range.start.line + 1}: ${message}`
            : message,
        );
        // What is left is the runner's: it asks the module for `tests`.
        return wrong(
          errors.some(ofTests)
            ? said.join("\n")
            : `The file defines no \`tests\`: ${said.join("\n")}`,
        );
      }
      const why = outcome.failure ?? "The program ended here.";
      if (!report.ended && !report.stop(why)) return wrong(why);
      return marked(checks.close(TESTS), diagnosticsOf(places, document.text));
    },
    run: async (context) => {
      const { document, print, signal, stdin = "", argv = [] } = context;
      const stderr: string[] = [];
      const outcome = await ghc(
        // As the editor's -Wall: a run that compiles shows its warnings too.
        ["-Wall"],
        document.text,
        document.files,
        (text) => print("stdout", text),
        (line) => stderr.push(line),
        (api, flags, text) => {
          untidy = true;
          input = { left: new TextEncoder().encode(stdin), atEnd: withoutInput(context) };
          const ran = api.run(flags, text, argv.map((one) => `${one}\0`).join(""));
          return ran.finally(() => {
            input = NOTHING;
          });
        },
        signal,
      );
      void alone(async () => tidy(await driver));
      // The host takes nothing more from a run it stopped.
      if (signal.aborted) return "error";
      const items: Item[] = [];
      const diagnostics = ofDocument(outcome.diagnostics, document);
      let said = programError(stderr.join("\n")).trim();
      if (textMessages(said).length > 0) said = "";
      // The driver asks for the module's `main` after loading; without one, GHC's answer has no position.
      if (/Not in scope: .(?:[A-Z][\w']*\.)+main\b/.test(said)) {
        diagnostics.push(
          ...diagnosticsOf(
            [{ severity: "error", message: "The program has no `main` function" }],
            "",
          ),
        );
        said = "";
      }
      // After a compile error the driver also says "load returned Failed".
      const text =
        diagnostics.length > 0 && /^user error \(load returned Failed\)$/.test(said) ? "" : said;
      if (text !== "")
        items.push({ kind: "text/x-ansi", data: { stream: "stderr", text: `${text}\n` } });
      else if (outcome.failure !== undefined && diagnostics.length === 0)
        items.push({
          kind: "text/x-ansi",
          data: { stream: "stderr", text: `${outcome.failure}\n` },
        });
      if (diagnostics.length > 0)
        items.push({ kind: "application/vnd.playground.diagnostics+json", data: diagnostics });
      return { status: outcome.ok ? "ok" : "error", items };
    },
  },
});
