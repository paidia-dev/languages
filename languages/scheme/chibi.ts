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
 * one JSON string to each request string and to each form.
 *
 * `(exit)` and a full heap end the interpreter: the answer says which, and
 * nothing more can be asked of it (`over`).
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
  pgPrint(stream: number, bytes: Uint8Array): void;
  pgExit(status: number): void;
  pgFull(): void;
}): Promise<Emscripten>;

/** The driver's answer; which fields are there depends on the request (`driver.scm`). */
export interface Answer {
  /** Of a form: each value it has, as `write` shows it. */
  values?: string[];
  error?: string;
  /** Of a form that failed: the calls in the program that led there, the innermost first. */
  calls?: Call[];
  /** The code of `(exit code)`. */
  exit?: number;
  /** An expanded form. */
  text?: string;
  /** The global names a form uses that nothing defines. */
  unbound?: string[];
  /** The driver itself failed: the module is unusable. */
  fatal?: boolean;
}

/** A call at a line of the program, counted from 1, in the procedure `name` or in none. */
export interface Call {
  name?: string;
  line: number;
}

export type Stream = "stdout" | "stderr";

export interface Chibi {
  /** One request: an operation character and its text, as `driver.scm` documents. */
  call(operation: "i" | "v" | "r" | "m" | "a" | "d" | "x", text?: string): Answer;
  /** Evaluates one form, which stands at `line` (from 1) of `file`; `main.scm` is the program. */
  eval(file: string, line: number, form: string): Answer;
  /** What the forms print from now on, as they print it. */
  onPrint(told: (stream: Stream, text: string) => void): void;
  /** What a page's tests report from now on, as it comes. */
  onReport(told: (text: string) => void): void;
  /** Whether the interpreter has ended: by `(exit)`, or by a full heap. */
  readonly over: boolean;
}

/** What leaves the interpreter for good, with the answer it leaves. */
class Over {
  readonly answer: Answer;
  constructor(answer: Answer) {
    this.answer = answer;
  }
}

const FULL = "out of memory: the program needs more than there is";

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
  importScripts("chibi.js");

  const [wasm, library] = await Promise.all([
    fetch("chibi.wasm").then((r) => r.arrayBuffer()),
    fetch("lib.json").then((r) => r.json() as Promise<Record<string, string>>),
  ]);
  let printed = (_: Stream, _text: string): void => {};
  // A character may come in two writes.
  const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
  const module = await createChibi({
    instantiateWasm(imports, done) {
      WebAssembly.instantiate(wasm, imports).then((r) => done(r.instance, r.module));
      return {};
    },
    // The interpreter prints by `pgPrint`; what Emscripten itself says is for nobody.
    print() {},
    printErr() {},
    pgPrint(stream, bytes) {
      const name = stream === 2 ? "stderr" : "stdout";
      const text = decoders[name].decode(bytes, { stream: true });
      if (text !== "") printed(name, text);
    },
    pgExit(status) {
      throw new Over({ exit: status });
    },
    pgFull() {
      throw new Over({ error: FULL });
    },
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

  let over = false;
  const ask = (name: string, types: string[], args: unknown[]): Answer => {
    if (over) throw new Error("Chibi has ended");
    let answer: Answer;
    try {
      answer = JSON.parse(module.ccall(name, "string", types, args)) as Answer;
    } catch (error) {
      over = true;
      if (error instanceof Over) return error.answer;
      throw error;
    }
    if (answer.fatal) throw new Error(`Chibi failed: ${answer.error ?? "no reason"}`);
    if (there !== "" && answer.error?.startsWith("couldn't find import"))
      answer.error += `. This playground has ${there}, besides Chibi's own`;
    return answer;
  };
  return {
    onPrint(listener) {
      printed = listener;
    },
    onReport(listener) {
      told = listener;
    },
    call: (operation, text = "") => ask("pg_call", ["string"], [operation + text]),
    eval: (file, line, form) => ask("pg_eval", ["string", "number", "string"], [file, line, form]),
    get over() {
      return over;
    },
  };
}
