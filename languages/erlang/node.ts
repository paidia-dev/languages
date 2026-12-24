/**
 * What a browser's worker has and Node.js's lacks, where the framework's checks and a site's
 * own remote run the package. In a browser there is nothing to do.
 */

type Threads = typeof import("node:worker_threads");
type Vm = typeof import("node:vm");

/** Imports a module of the package. Under Node.js a classic script's own `import()` does not work. */
export async function importModule(path: string): Promise<unknown> {
  const vm = self.playground.node?.getBuiltinModule("node:vm") as Vm | undefined;
  if (vm === undefined) return import(/* @vite-ignore */ self.playground.url(path));
  const load = vm.runInThisContext("(url) => import(url)", {
    importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
  }) as (url: string) => Promise<unknown>;
  return load(self.playground.url(path));
}

/**
 * Node.js 24 may crash as a whole when a worker ends while it compiles a WebAssembly module as a
 * stream, which a virtual machine started ahead makes likely. From the module's bytes it does not.
 */
export function provideCompiler(): void {
  if (self.playground.node === undefined) return;
  WebAssembly.instantiateStreaming = async (response, imports) =>
    WebAssembly.instantiate(await (await response).arrayBuffer(), imports);
}

/** A location, which Emscripten's loader reads the script's directory from. */
export function provideLocation(): void {
  const scope = globalThis as unknown as { location?: unknown };
  scope.location ??= new URL("https://erlang.invalid/");
}

/** What a browser's worker finds in its global scope; the thread's own module comes next. */
const SCOPE = `
const { parentPort, workerData } = require("node:worker_threads");
globalThis.self = globalThis;
globalThis.name = workerData.name;
globalThis.WorkerGlobalScope = class {};
globalThis.postMessage = (message, transfer) => parentPort.postMessage(message, transfer);
import(workerData.url).then(() => {
  parentPort.on("message", (data) => globalThis.onmessage?.({ data }));
});
`;

/** Module workers: the BEAM's loader starts its threads by `new Worker(url)`. */
export function provideWorkers(): void {
  const threads = self.playground.node?.getBuiltinModule("node:worker_threads") as
    | Threads
    | undefined;
  if (threads === undefined) return;
  const { Worker: Thread } = threads;
  class ModuleWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror: ((event: { message: string; preventDefault(): void }) => void) | null = null;
    #thread: InstanceType<Threads["Worker"]>;
    constructor(url: URL, { name }: { name?: string } = {}) {
      this.#thread = new Thread(SCOPE, {
        eval: true,
        workerData: { url: String(url), name },
      });
      this.#thread.on("message", (data) => this.onmessage?.({ data }));
      // Node.js hands on an error before what the thread sent last, its end after both.
      this.#thread.on("error", (error) =>
        this.#thread.on("exit", () =>
          this.onerror?.({ message: String(error), preventDefault() {} }),
        ),
      );
    }
    postMessage(message: unknown, transfer?: import("node:worker_threads").Transferable[]) {
      this.#thread.postMessage(message, transfer);
    }
    terminate() {
      void this.#thread.terminate();
    }
  }
  Object.assign(globalThis, { Worker: ModuleWorker, WorkerGlobalScope: class {} });
}
