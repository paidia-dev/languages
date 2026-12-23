/**
 * Starts Chibi-Scheme, built to WebAssembly (modules/languages/_scheme/chibi.nix),
 * from the package's own files, for both workers (`run.ts`, `lsp.ts`):
 *
 *   chibi.js    Emscripten's loader, a classic script that defines `createChibi`
 *   chibi.wasm  the interpreter
 *   lib.json    the Scheme libraries, path to text
 *
 * The libraries are written into the module's in-memory file system, where
 * the interpreter looks for them, with those a site added (`library.ts`); so
 * are the files a program writes, which live and die with the module. The
 * driver (`driver.scm`) is part of each worker's bundle, as text. It answers
 * one JSON string to each request string.
 */

interface Emscripten {
  FS: {
    mkdir(path: string): void;
    writeFile(path: string, data: string): void;
    makedev(major: number, minor: number): number;
    registerDevice(device: number, operations: object): void;
    mkdev(path: string, device: number): void;
  };
  ccall(name: string, returns: "string", types: string[], args: unknown[]): string;
}

declare function createChibi(options: {
  instantiateWasm(
    imports: WebAssembly.Imports,
    done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void,
  ): object;
  print(text: string): void;
  printErr(text: string): void;
}): Promise<Emscripten>;

/** The driver's answer; which fields are there depends on the request (`driver.scm`). */
export interface Answer {
  out?: string;
  err?: string;
  value?: string;
  error?: string;
  /** The code of `(exit code)`. */
  exit?: number;
  /** An expanded form. */
  text?: string;
  /** The global names a form uses that nothing defines. */
  unbound?: string[];
  /** An exception no Scheme handler caught (the stack or heap ran out); `error` says which. */
  recovered?: boolean;
  /** The driver itself failed: the module is unusable. */
  fatal?: boolean;
}

export interface Chibi {
  /** One request: an operation character and its text, as `driver.scm` documents. */
  call(operation: "i" | "v" | "r" | "e" | "t" | "s" | "a" | "d" | "x", text?: string): Answer;
  /** What the forms of a page's tests (`t`) report from now on, as it comes. */
  onReport(told: (text: string) => void): void;
}

/** Where the interpreter finds its libraries. */
const LIBRARY_ROOT = "/share/chibi";

/** The tree of a library's directories, made once each. */
function writeFiles(fs: Emscripten["FS"], root: string, files: Record<string, string>): void {
  const made = new Set<string>();
  const mkdirs = (directory: string) => {
    if (made.has(directory)) return;
    const parent = directory.slice(0, directory.lastIndexOf("/"));
    if (parent) mkdirs(parent);
    fs.mkdir(directory);
    made.add(directory);
  };
  mkdirs(root);
  for (const [path, text] of Object.entries(files)) {
    const file = `${root}/${path}`;
    mkdirs(file.slice(0, file.lastIndexOf("/")));
    fs.writeFile(file, text);
  }
}

/**
 * Starts an interpreter with the files `added` beside its own libraries. `there` is what a site
 * added, for the error of an `import` that finds nothing.
 */
export async function startChibi(
  driver: string,
  added: Record<string, string>,
  there = "",
): Promise<Chibi> {
  // The loader asks for the worker's location; a worker made from a blob: URL
  // has one, the kit's Node world does not.
  const scope = globalThis as unknown as { location?: unknown };
  if (scope.location === undefined)
    Object.defineProperty(scope, "location", { value: { href: "blob:null/chibi" } });
  importScripts("chibi.js");

  const [wasm, library] = await Promise.all([
    fetch("chibi.wasm").then((r) => r.arrayBuffer()),
    fetch("lib.json").then((r) => r.json() as Promise<Record<string, string>>),
  ]);
  const module = await createChibi({
    instantiateWasm(imports, done) {
      WebAssembly.instantiate(wasm, imports).then((r) => done(r.instance, r.module));
      return {};
    },
    // What the interpreter itself writes (warnings of its own) goes nowhere:
    // a program's output is what the driver captures.
    print() {},
    printErr() {},
  });
  writeFiles(module.FS, LIBRARY_ROOT, { ...library, ...added });
  module.FS.writeFile("/driver.scm", driver);
  let told = (_: string): void => {};
  const decoder = new TextDecoder();
  const device = module.FS.makedev(64, 0);
  module.FS.registerDevice(device, {
    open() {},
    close() {},
    write(_: unknown, buffer: Uint8Array, offset: number, length: number) {
      told(decoder.decode(buffer.subarray(offset, offset + length), { stream: true }));
      return length;
    },
  });
  module.FS.mkdev("/dev/pgtests", device);

  const started = module.ccall("pg_init", "string", [], []);
  if (started !== "") throw new Error(`Chibi did not start: ${started}`);

  return {
    onReport(listener) {
      told = listener;
    },
    call(operation, text = "") {
      const answer = JSON.parse(
        module.ccall("pg_call", "string", ["string"], [operation + text]),
      ) as Answer;
      if (answer.fatal) throw new Error(`Chibi failed: ${answer.error ?? "no reason"}`);
      if (there !== "" && answer.error?.startsWith("couldn't find import"))
        answer.error += `. This playground has ${there}, besides Chibi's own`;
      return answer;
    },
  };
}
