/** The Ruby that stays and answers about a program without running it (./server.rb). */
import { Directory, type Inode } from "@bjorn3/browser_wasi_shim";
import { addFiles, type Bundle, serveScript, Trap } from "./engine.ts";
import SERVER from "./server.rb?raw";

export interface Server {
  /** Calls a method of ./server.rb that needs only Ruby itself. */
  call(method: string, ...args: unknown[]): unknown;
  /** Calls one that needs the types, after loading them if this is the first. */
  typed(method: string, ...args: unknown[]): Promise<unknown>;
}

/**
 * Starts it on Ruby's `library`. `types` fetches the bundles with TypeProf and the signatures
 * (./library.ts), which take seconds to load: they are loaded at the first `typed` call, in steps, so
 * that `call` is answered in between.
 */
export function startServer(
  module: WebAssembly.Module,
  library: Bundle,
  types: () => Promise<Bundle[]>,
): Server {
  const boot = () => {
    const root = new Map<string, Inode>([["tmp", new Directory(new Map())]]);
    addFiles(root, library);
    addFiles(root, { "playground/server.rb": SERVER });
    const decoder = new TextDecoder();
    const ask = serveScript(
      module,
      root,
      ["--disable=gems", "-I/types/lib", "/playground/server.rb"],
      { write: (_, chunk) => console.warn(decoder.decode(chunk, { stream: true })) },
    );
    return { root, ask, loaded: undefined as Promise<void> | undefined };
  };
  let ruby = boot();

  const call = (method: string, ...args: unknown[]): unknown => {
    try {
      return JSON.parse(ruby.ask(JSON.stringify([method, ...args])));
    } catch (error) {
      // An instance that trapped is of no more use.
      if (error instanceof Trap) ruby = boot();
      throw error;
    }
  };
  const load = async (root: Map<string, Inode>) => {
    for (const bundle of await types()) addFiles(root, bundle);
    while ((call("load") as number) > 0) await new Promise((done) => setTimeout(done));
  };
  return {
    call,
    typed: async (method, ...args) => {
      ruby.loaded ??= load(ruby.root);
      await ruby.loaded;
      return call(method, ...args);
    },
  };
}
