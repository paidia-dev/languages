/**
 * The Scala 3 compiler in this worker: the browser bundle of EPFL's fork (scala3-on-wasm), the
 * compiler and the Scala.js linker as one WebAssembly module (`scala-compiler.wasm`, loaded by
 * `scala-compiler.js`, ./build.ts). The fork runs its own worker protocol inside the module
 * (`startScala3BrowserIDEWorker`: `compile`, `run`, `stdin` in; `compile-result`, `run-output`,
 * `run-result`, `awaiting-input` out), written for a dedicated worker of its own. Here it shares the worker
 * with the playground's JSON-RPC: its listener is kept aside when it installs, and the messages it
 * posts (objects, never strings) are taken before they reach the page.
 *
 * Its files are the package's: the manifest the fork reads, `scala-compiler.json`, is
 * ./build.ts's, with the package's paths, which the frame's `fetch` answers (the framework's
 * docs/protocol.md §3.1). Two things the frame's world does not give it are added here, for blobs
 * this worker makes itself:
 *   - `fetch` of a `blob:` URL it created (the fork fetches the module it links for a macro);
 *   - under the conformance kit's Node world, `import()` of the program it links, which Node
 *     cannot import from a `blob:` URL: a `data:` URL there, each its own, or Node would run a
 *     program that comes again only once.
 */
import { createMemoryFileSystem } from "scala3-compiler-sjs-browser/memory-fs.js";
import { joinZips } from "./zip.ts";

/** A diagnostic as the fork gives it: every position from 0, `null` where unknown. */
export interface ForkDiagnostic {
  severity: "error" | "warning";
  message: string;
  rendered: string;
  file: string | null;
  line: number | null;
  column: number | null;
  endLine: number | null;
  endColumn: number | null;
  code: string | null;
}

export interface SourceFile {
  path: string;
  content: string;
}

export interface Compiled {
  ok: boolean;
  diagnostics: ForkDiagnostic[];
  /** The compiler's own messages, as it prints them. */
  log: string[];
}

export type Stream = "stdout" | "stderr";

/** The program's uncaught exception. */
export interface Thrown {
  /** As its `toString` reads. */
  text: string;
  /** JavaScript's stack, the address of the program's module in it, and that module's source map. */
  stack: string;
  module: string;
  sourceMap: string;
}

export interface Ran {
  /** Compiled and ran to its end without an exception. */
  ok: boolean;
  /** Why it did not run: no entry point, or the compiler's crash. */
  output: string;
  /** What the linker misses: classes and methods of Java's that Scala.js does not have. */
  missing: string[];
  thrown?: Thrown;
  diagnostics: ForkDiagnostic[];
  /** The program asked for more input than there was. */
  starved: boolean;
}

export interface Scala {
  /** The compiler's version: Scala's, as the fork's manifest names it. */
  version: string;
  compile(files: SourceFile[], options?: string[]): Promise<Compiled>;
  /**
   * Compiles and runs the files' entry point (a `@main` or `object Main`) with `args`. `more` gives the
   * next line of standard input when the program reads past what it got (`null`: there is none).
   */
  run(
    files: SourceFile[],
    args: string[],
    more: () => Promise<string | null>,
    print: (stream: Stream, text: string) => void,
  ): Promise<Ran>;
}

interface NodeModules {
  getBuiltinModule(name: string): unknown;
}

type ForkMessage = { type: string } & Record<string, unknown>;

const scope = globalThis as unknown as {
  postMessage(message: unknown): void;
  addEventListener(type: string, listener: unknown): void;
  fetch: typeof fetch;
  Blob: typeof Blob;
  __scala3CompilerSJSHostFS?: unknown;
  playground: { url(path: string): string; node?: NodeModules };
};

/** Blobs this worker made, by URL, which `fetch` answers. */
function answerOwnBlobs(node: NodeModules | undefined): void {
  const made = new Map<string, Blob>();
  const create = URL.createObjectURL.bind(URL);
  const texts = new WeakMap<Blob, string>();
  let count = 0;
  if (node) {
    // Node imports `data:` URLs, not `blob:` ones: a script's text is kept beside its blob.
    const Base = scope.Blob;
    scope.Blob = class extends Base {
      constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
        super(parts, options);
        if (parts?.every((p) => typeof p === "string")) texts.set(this, parts.join(""));
      }
    };
  }
  URL.createObjectURL = (blob: Blob | MediaSource) => {
    const text = blob instanceof Blob ? texts.get(blob) : undefined;
    const url =
      node && text !== undefined && blob instanceof Blob && blob.type === "text/javascript"
        ? `data:text/javascript,${encodeURIComponent(`${text}\n//${count++}`)}`
        : create(blob);
    if (blob instanceof Blob) made.set(url, blob);
    return url;
  };
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.revokeObjectURL = (url: string) => {
    made.delete(url);
    if (url.startsWith("blob:")) revoke(url);
  };
  const platformFetch = scope.fetch.bind(scope);
  scope.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    // The module of a macro gives a URL object.
    const blob = input instanceof Request ? undefined : made.get(String(input));
    return blob ? Promise.resolve(new Response(blob)) : platformFetch(input, init);
  };
}

/** Imports the compiler's module: from its `blob:` URL, or under Node from a file. */
async function importCompiler(node: NodeModules | undefined): Promise<Record<string, unknown>> {
  if (!node) return import(/* @vite-ignore */ scope.playground.url("scala-compiler.js"));
  const fs = node.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = node.getBuiltinModule("node:os") as typeof import("node:os");
  const vm = node.getBuiltinModule("node:vm") as typeof import("node:vm");
  const dir = fs.mkdtempSync(`${os.tmpdir()}/scala-`);
  try {
    const text = await (await fetch("scala-compiler.js")).text();
    fs.writeFileSync(`${dir}/scala-compiler.mjs`, text);
    const load = vm.runInThisContext("(url) => import(url)", {
      importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
    }) as (url: string) => Promise<Record<string, unknown>>;
    return await load(`file://${dir}/scala-compiler.mjs`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Starts the compiler with the site's libraries, two files of each (./libraries.ts): `types` on the
 * class path, `code` beside the Scala.js code of Scala's own, for a worker that links programs.
 */
export async function load(
  types: readonly string[] = [],
  code: readonly string[] = [],
): Promise<Scala> {
  const node = scope.playground.node;
  answerOwnBlobs(node);
  const manifest = (await (await fetch("scala-compiler.json")).json()) as {
    compilerVersion: string;
    classpath: { path: string; url: string }[];
    runtimeIR: string;
  };
  manifest.classpath.push(...types.map((url) => ({ path: `/site/${url}`, url })));
  if (code.length > 0) {
    // The fork reads one file, before the first run.
    const bytes = async (url: string) => new Uint8Array(await (await fetch(url)).arrayBuffer());
    const all = await Promise.all([manifest.runtimeIR, ...code].map(bytes));
    manifest.runtimeIR = URL.createObjectURL(new Blob(joinZips(all)));
  }
  // The compiler's file system, which its own I/O finds as a global (the fork's worker.js).
  const fs = createMemoryFileSystem();
  scope.__scala3CompilerSJSHostFS = fs.hostFS;
  const compiler = await importCompiler(node);
  const start = compiler["startScala3BrowserIDEWorker"];
  if (typeof start !== "function")
    throw new Error("scala-compiler.js: no startScala3BrowserIDEWorker");

  // The fork's side: its listener, and what it posts.
  type Listener = (event: { data: ForkMessage }) => void;
  let deliver: Listener | undefined;
  let receive: (message: ForkMessage) => void = () => {};
  const add = scope.addEventListener;
  const post = scope.postMessage;
  scope.postMessage = (message: unknown) => {
    if (typeof message === "string") post.call(scope, message);
    else if (message && typeof message === "object") receive(message as ForkMessage);
  };
  scope.addEventListener = (type: string, listener: unknown) => {
    if (type === "message" && deliver === undefined && typeof listener === "function")
      deliver = listener as Listener;
    else add.call(scope, type, listener);
  };
  const ready = new Promise<void>((resolve, reject) => {
    receive = (message) => {
      if (message.type === "ready") resolve();
      if (message.type === "runtime-error") reject(new Error(String(message["error"])));
    };
  });
  // The macro runtime imports JSZip by URL, from the module it links.
  const jszipWrapperUrl = URL.createObjectURL(
    new Blob(["export default globalThis.JSZip;\n"], { type: "text/javascript" }),
  );
  try {
    start({ manifest, fs, jszipWrapperUrl });
  } finally {
    scope.addEventListener = add;
  }
  await ready;
  const send = (message: ForkMessage) => deliver?.({ data: message });

  // The fork takes one request at a time. Those of a worker that runs programs come so (./run.ts).
  let last: Promise<unknown> = Promise.resolve();
  const compile = (files: SourceFile[], options: string[] = []) => {
    const compiled = last.then(
      () =>
        new Promise<Compiled>((resolve, reject) => {
          receive = (message) => {
            if (message.type === "runtime-error") reject(new Error(String(message["error"])));
            if (message.type !== "compile-result") return;
            if (typeof message["error"] === "string" && message["error"] !== "")
              reject(new Error(message["error"]));
            else
              resolve({
                ok: message["ok"] === true,
                diagnostics: (message["diagnostics"] ?? []) as ForkDiagnostic[],
                log: (message["compilerLog"] ?? []) as string[],
              });
          };
          send({ type: "compile", files, scalacOptions: options });
        }),
    );
    last = compiled.catch(() => {});
    return compiled;
  };

  const run: Scala["run"] = (files, args, more, print) =>
    new Promise<Ran>((resolve, reject) => {
      // Each line the program waits for runs it again from its start with the input so far
      // (the fork's runner): what it printed before is printed again, so only the rest is new.
      let shown = 0;
      let printed = 0;
      const text = (value: unknown) => (typeof value === "string" ? value : "");
      receive = (message) => {
        switch (message.type) {
          case "run-output": {
            const said = text(message["text"]);
            const fresh = said.slice(Math.max(0, shown - printed));
            printed += said.length;
            shown = Math.max(shown, printed);
            if (fresh !== "") print(message["stream"] as Stream, fresh);
            return;
          }
          case "awaiting-input": {
            more().then((line) => {
              if (line === null)
                resolve({ ok: false, output: "", missing: [], diagnostics: [], starved: true });
              else {
                printed = 0;
                send({ type: "stdin", line });
              }
            }, reject);
            return;
          }
          case "run-result": {
            const thrown = message["exception"];
            resolve({
              ok: message["ok"] === true,
              output: text(message["output"]),
              missing: (message["linkErrors"] ?? []) as string[],
              ...(typeof thrown === "string"
                ? {
                    thrown: {
                      text: thrown,
                      stack: text(message["stack"]),
                      module: text(message["module"]),
                      sourceMap: text(message["sourceMap"]),
                    },
                  }
                : {}),
              diagnostics: (message["diagnostics"] ?? []) as ForkDiagnostic[],
              starved: false,
            });
            return;
          }
          case "runtime-error":
            reject(new Error(String(message["error"])));
            return;
        }
      };
      send({ type: "run", files, args });
    });

  return { version: manifest.compilerVersion, compile, run };
}
