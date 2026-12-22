/** The Ruby that stays and answers about a program without running it (./server.rb). */
import { Directory, type Inode } from "@bjorn3/browser_wasi_shim";
import { addFiles, type Bundle, serveScript, Trap } from "./engine.ts";
import SERVER from "./server.rb?raw";

export interface Server {
  /** Calls a method of ./server.rb that needs only Ruby itself. */
  call(method: string, ...args: unknown[]): unknown;
  /** Whether the types are there. */
  ready(): boolean;
  /** Calls one that needs the types, after loading them if this is the first. */
  typed(method: string, ...args: unknown[]): Promise<unknown>;
}

/**
 * Starts it on Ruby's `library`. `types` fetches the bundles with TypeProf and the signatures
 * (./library.ts), which take seconds to load: they are loaded at the first `typed` call, in many short
 * steps, so that `call` is answered in between, and a run in the same worker.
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
    return { root, ask, loaded: undefined as Promise<void> | undefined, ready: false };
  };
  let ruby = boot();

  const call = (method: string, ...args: unknown[]): unknown => {
    let answer: string;
    try {
      answer = ruby.ask(JSON.stringify([method, ...args]));
    } catch (error) {
      // An instance that trapped is of no more use.
      if (error instanceof Trap) ruby = boot();
      throw error;
    }
    const [value, message] = JSON.parse(answer) as [unknown, string?];
    if (message !== undefined) throw new Error(message);
    return value;
  };
  const load = async (it: typeof ruby) => {
    for (const bundle of await types()) addFiles(it.root, bundle);
    while (it === ruby && call("load")) await new Promise((done) => setTimeout(done));
    it.ready = true;
  };
  return {
    call,
    ready: () => ruby.ready,
    typed: async (method, ...args) => {
      // Calls for other documents are answered meanwhile. If one of them stops this Ruby, the next
      // loads them again.
      for (let it: typeof ruby | undefined; it !== ruby; ) {
        it = ruby;
        it.loaded ??= load(it);
        await it.loaded;
      }
      return call(method, ...args);
    },
  };
}
