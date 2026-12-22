/**
 * .NET in the worker, from files that are already in memory: Microsoft's browser build of the
 * runtime (Mono's interpreter, one thread), started through its loader's own settings. A runtime
 * cannot be ended or cleaned.
 */

/** What the loader's own API gives, as far as it is used here. */
interface Api {
  getAssemblyExports(assembly: string): Promise<unknown>;
  setModuleImports(name: string, imports: Record<string, unknown>): void;
  localHeapViewU8(): Uint8Array;
}

interface Asset {
  name: string;
  virtualPath?: string;
  buffer?: Uint8Array | ArrayBuffer;
  pendingDownload?: { name: string; url: string; response: Promise<Response> };
  moduleExports?: unknown;
}

interface Builder {
  withConfig(config: Record<string, unknown>): Builder;
  withModuleConfig(config: Record<string, unknown>): Builder;
  create(): Promise<Api>;
}

interface Modules {
  loader: { dotnet: Builder };
  runtime: unknown;
  native: unknown;
  stop(): void;
  watch(told: (error: unknown) => void): void;
}

export interface Files {
  /** `dotnet.native.wasm`. */
  native: WebAssembly.Module;
  /** ICU's data; without it the runtime knows only the invariant culture. */
  icu?: Uint8Array | undefined;
  /** The assemblies by file name. */
  assemblies: Map<string, Uint8Array>;
}

export interface Options {
  /** The assembly with the entry point, for `Assembly.GetEntryAssembly()`. */
  main: string;
  /** Takes each byte the runtime writes on its standard output and error. */
  stdout?: (byte: number) => void;
  stderr?: (byte: number) => void;
  /** Told when the runtime ends in work of its own, not in a call: what waits for it then waits forever. */
  fell: (error: unknown) => void;
}

export interface Runtime extends Omit<Api, "localHeapViewU8"> {
  /** The bytes of memory it has. */
  memory(): number;
  /** Ends what the runtime still has waiting: its timers no longer call into it. */
  stop(): void;
}

declare function importScripts(...paths: string[]): void;

/** Starts a runtime; `dotnet.js` is the script ./bundle.ts makes. */
export async function startRuntime(files: Files, options: Options): Promise<Runtime> {
  const scope = globalThis as { dotnetModules?: Modules | undefined };
  if (!scope.dotnetModules) importScripts("dotnet.js");
  const modules = scope.dotnetModules as Modules;
  // The next runtime needs new ones. A script's variable cannot be deleted.
  scope.dotnetModules = undefined;

  modules.watch(options.fell);

  // The loader compiles what a server answers; here it is given the module.
  WebAssembly.compileStreaming = async () => files.native;
  const wasm = "dotnet.native.wasm";
  const headers = { "content-type": "application/wasm" };
  const response = Promise.resolve(new Response(null, { headers }));

  const asset = ([name, buffer]: [string, Uint8Array]): Asset => ({
    name,
    virtualPath: name,
    buffer,
  });
  const api = await modules.loader.dotnet
    .withConfig({
      mainAssemblyName: options.main,
      // The same for every reader: a program prints numbers and dates one way.
      globalizationMode: files.icu ? "all" : "invariant",
      applicationCulture: "en-US",
      virtualWorkingDirectory: "/",
      debugLevel: 0,
      resources: {
        hash: "",
        jsModuleNative: [{ name: "dotnet.native.js", moduleExports: modules.native }],
        jsModuleRuntime: [{ name: "dotnet.runtime.js", moduleExports: modules.runtime }],
        wasmNative: [{ name: wasm, pendingDownload: { name: wasm, url: wasm, response } }],
        icu: files.icu ? [asset(["icudt.dat", files.icu])] : [],
        // All of them, not the core library alone: the runtime starts when these are there, while
        // those listed as `assembly` may still be missing.
        coreAssembly: [...files.assemblies].map(asset),
      },
    })
    .withModuleConfig({
      stdout: options.stdout,
      stderr: options.stderr,
      onAbort: options.fell,
      onExit: (code: number) => options.fell(new Error(`exit code ${code}`)),
    })
    .create();
  return {
    getAssemblyExports: (assembly) => api.getAssemblyExports(assembly),
    setModuleImports: (name, imports) => api.setModuleImports(name, imports),
    memory: () => api.localHeapViewU8().length,
    stop: () => modules.stop(),
  };
}
