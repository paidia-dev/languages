/**
 * The package's compiler (languages/csharp/server, languages/fsharp/server), in a .NET runtime of
 * its own that stays between requests. It answers one call at a time. A program can be nested so
 * deeply that the compiler runs out of stack, and .NET ends then: the next call starts it again.
 */
import type { Diagnostic } from "@paidia/worker";
import { type Runtime, startRuntime } from "./runtime.ts";

/** What the servers export; the answers are JSON. */
interface Exports {
  Reference(name: string, image: Uint8Array): void;
  /** The parts of Roslyn's services, a line for each: C#'s only. */
  Services?(parts: string): void;
  Image(): Uint8Array;
  Symbols(): Uint8Array;
  [name: string]: ((...given: never[]) => unknown) | undefined;
}

export interface Parts {
  /** `dotnet.native.wasm`. */
  native: WebAssembly.Module;
  /** The compiler's own assemblies, and `services.txt`. */
  files: Map<string, Uint8Array>;
  /** The assemblies a program is compiled against: .NET's, and those it runs with beside it. */
  references: Map<string, Uint8Array>;
  /** The documentation of a member of the library by its id, as XML. */
  documentation?: Record<string, string>[];
}

/** The assembly, and its symbols. */
export interface Program {
  image: Uint8Array;
  symbols: Uint8Array;
}

export type Compiled =
  | { ok: true; program: Program; diagnostics: Diagnostic[] }
  | { ok: false; diagnostics: Diagnostic[] };

/** The compiler ended on this text, and why. */
export class Stopped extends Error {}

/** With more memory than this, in bytes, the compiler starts anew: .NET gives none of it back. */
const MOST_MEMORY = 1.4 * 2 ** 30;

/** How much of its last words is kept, in characters: the reason is first, then the whole stack. */
const KEPT = 4096;

const NEEDED = ["flush", "leaving", "note", "over"];

interface Running {
  runtime: Runtime;
  exports: Exports;
  /** Rejects when the runtime ends. */
  fell: Promise<never>;
}

export class Compiler {
  readonly #parts: Parts;
  #running: Promise<Running> | undefined;
  #last: Promise<unknown> = Promise.resolve();
  /** What the runtime wrote on its standard error in this call: why it ends, if it does. */
  #words = "";

  constructor(parts: Parts) {
    this.#parts = parts;
  }

  /** When the calls made so far are answered. */
  async idle(): Promise<void> {
    await this.#last;
  }

  /** Calls one of the server's functions, after those called before it. */
  ask<T>(name: string, ...given: unknown[]): Promise<T> {
    return this.#queue(async (running) => JSON.parse(await this.#call(running, name, given)));
  }

  /** The program of a document whose own lines begin at `firstLine`. */
  compile(text: string, firstLine: number): Promise<Compiled> {
    return this.#queue(async (running) => {
      const { ok, diagnostics } = JSON.parse(
        await this.#call(running, "Compile", [text, firstLine]),
      ) as Compiled;
      if (!ok) return { ok, diagnostics };
      // Copies: the views .NET gives are of its memory.
      const { exports } = running;
      const [image, symbols] = [exports.Image().slice(), exports.Symbols().slice()];
      return { ok, diagnostics, program: { image, symbols } };
    });
  }

  #queue<T>(work: (running: Running) => Promise<T>): Promise<T> {
    const turn = this.#last.then(async () => {
      this.#running ??= this.#start().catch((error) => {
        this.#running = undefined;
        throw error;
      });
      const running = await this.#running;
      try {
        return await work(running);
      } finally {
        if (this.#running !== undefined && running.runtime.memory() > MOST_MEMORY)
          this.#end(running.runtime);
      }
    });
    this.#last = turn.catch(() => undefined);
    return turn;
  }

  async #call(
    { runtime, exports, fell }: Running,
    name: string,
    given: unknown[],
  ): Promise<string> {
    const called = exports[name] as ((...given: unknown[]) => unknown) | undefined;
    if (!called) throw new Error(`the compiler has no ${name}`);
    this.#words = "";
    try {
      return (await Promise.race([called(...given), fell])) as string;
    } catch (error) {
      // An exception of .NET's leaves the runtime as it was; anything else has ended it.
      try {
        if (!(error instanceof RangeError || error instanceof WebAssembly.RuntimeError)) {
          exports.Image();
          throw error;
        }
      } catch (after) {
        if (after === error) throw error;
      }
      this.#end(runtime);
      throw new Stopped(whyStopped(error, this.#words));
    }
  }

  #end(runtime: Runtime) {
    runtime.stop();
    this.#running = undefined;
  }

  async #start(): Promise<Running> {
    const { native, files, references, documentation } = this.#parts;
    this.#words = "";
    const decoder = new TextDecoder();
    const assemblies = new Map(files);
    const services = assemblies.get("services.txt");
    assemblies.delete("services.txt");
    let tell: (error: unknown) => void = () => undefined;
    const fell = new Promise<never>((_, reject) => {
      tell = reject;
    });
    fell.catch(() => undefined);
    const runtime = await startRuntime(
      { native, assemblies },
      {
        main: "Server.dll",
        fell: tell,
        stderr: (byte) => {
          if (this.#words.length < KEPT)
            this.#words += decoder.decode(Uint8Array.of(byte), { stream: true });
        },
      },
    );
    runtime.setModuleImports("playground", {
      ...Object.fromEntries(NEEDED.map((name) => [name, () => undefined])),
      documentation: (id: string) =>
        documentation?.find((some) => Object.hasOwn(some, id))?.[id] ?? "",
    });
    const { Playground } = (await runtime.getAssemblyExports("Server.dll")) as {
      Playground: { Server: Exports };
    };
    const exports = Playground.Server;
    for (const [name, image] of references) exports.Reference(name, image);
    if (services) exports.Services?.(new TextDecoder().decode(services));
    return { runtime, exports, fell };
  }
}

/** Why the compiler ended, for the reader. */
export function whyStopped(error: unknown, words: string): string {
  const text = `${words}\n${String(error)}`;
  if (error instanceof RangeError || /StackOverflow|call stack|recursion/i.test(text))
    return "This program is nested too deeply for the compiler, which has 1 MB of stack in a page.";
  if (/OutOfMemory|out of memory/i.test(text))
    return "This program is too large for the compiler, which has 2 GB of memory in a page.";
  return `The compiler stopped on this program: ${String(error)}`;
}

/** The compiler's own end as a problem of the text it was given, at its first line. */
export function stoppedAt(line: number, error: Stopped, source: string): Diagnostic {
  const start = { line, character: 0 };
  return { range: { start, end: start }, severity: 1, source, message: error.message };
}
