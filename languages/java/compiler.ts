/**
 * teavm-javac's library (`compiler.wasm`, github.com/konsoletyper/teavm-javac): OpenJDK's javac
 * and TeaVM's compiler from class files to WebAssembly, in one module, with the two class
 * libraries it reads (`sdk.bin`, the signatures javac types against; `classlib.bin`, TeaVM's
 * implementation). Its API is `CompilerLib` in that project's README.
 */
import { load } from "teavm-runtime";
import { listClass } from "./bytecode.ts";
import { launcher, mainOf } from "./launcher.ts";
import { type JavacDiagnostic, renamed, type SourceFile } from "./sources.ts";

/** A diagnostic of either compiler; `type` says whose. */
interface LibraryDiagnostic extends JavacDiagnostic {
  type: "javac" | "teavm";
  lineNumber: number;
}

interface Library {
  createCompiler(): {
    setSdk(content: Int8Array): void;
    setTeaVMClasslib(content: Int8Array): void;
    addSourceFile(path: string, content: string): void;
    clearSourceFiles(): void;
    clearOutputFiles(): void;
    listOutputFiles(): string[];
    getOutputFile(path: string): Int8Array | null;
    addOutputClassFile(path: string, content: Int8Array): void;
    onDiagnostic(listener: (diagnostic: LibraryDiagnostic) => void): { destroy(): void };
    compile(): boolean;
    detectMainClasses(): string[];
    generateWebAssembly(options: {
      outputName: string;
      mainClass: string;
      assertionsRemoved: boolean;
    }): Promise<boolean>;
    getWebAssemblyOutputFile(name: string): Int8Array | null;
  };
}

export interface Compiled {
  ok: boolean;
  /** The files under the names they were compiled as; the document is the first. */
  files: SourceFile[];
  diagnostics: JavacDiagnostic[];
  /** The class files by path, and the classes that have a `main`, as `pkg.Name`. */
  classes: Map<string, Int8Array>;
  mains: string[];
}

/** What TeaVM says of a program javac accepts: most often a class or method it does not have. */
export interface TeaVMProblem {
  severity: string;
  message: string;
  /** The place: a file name and a line from 1, where TeaVM knows them. */
  file: string | null;
  line: number;
}

export interface Linked {
  module?: Uint8Array<ArrayBuffer>;
  problems: TeaVMProblem[];
  /** Why Java does not start this `main` (./launcher.ts). */
  refused?: string;
}

/**
 * The compilers, one program at a time: each call waits for those before it. A call whose signal
 * aborts rejects at once, so that a stopped run has its answer while another's program compiles.
 */
export interface Java {
  compile(files: SourceFile[], signal?: AbortSignal): Promise<Compiled>;
  /** Compiles the class files to one WebAssembly module, which starts at `main`. */
  link(compiled: Compiled, main: string, signal?: AbortSignal): Promise<Linked>;
}

async function bytes(path: string): Promise<Int8Array<ArrayBuffer>> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return new Int8Array(await response.arrayBuffer());
}

/** Loads the module, with what `link` needs unless the worker only compiles. */
export async function loadCompiler({ links }: { links: boolean }): Promise<Java> {
  const [first, sdk, classlib] = await Promise.all([
    load("compiler.wasm"),
    bytes("sdk.bin"),
    links ? bytes("classlib.bin") : undefined,
  ]);
  let module = first;
  const create = () => {
    const fresh = (module.exports as unknown as Library).createCompiler();
    fresh.setSdk(sdk);
    if (classlib) fresh.setTeaVMClasslib(classlib);
    return fresh;
  };
  let compiler = create();

  // V8 13.6 and 14.6 (Node.js 24 and 26) miscompile the module once they optimize it, and from
  // then on every link fails, with a new compiler too: V8 keeps its code for the same bytes. So
  // the module is loaded again with a custom section of its own, which makes them other bytes.
  let reloads = 0;
  const reload = async () => {
    const wasm = await bytes("compiler.wasm");
    const other = new Uint8Array(wasm.length + 4);
    other.set(new Uint8Array(wasm.buffer));
    // A custom section (0) of two bytes: a name of one letter.
    other.set([0, 2, 1, 65 + (reloads++ % 26)], wasm.length);
    module = await load(other);
    compiler = create();
  };

  /** What each compiler last said on a new module when it failed, until it does its work again. */
  const known = new Map<string, string>();

  /**
   * Does `work`, again on a new module if it failed: V8's error arrives as an exception of Java's,
   * like one of the compiler's own. Either compiler can also fail on a program rather than refuse
   * it: javac throws where it needs a class of the JDK that TeaVM's library lacks, for one. Then
   * the new module says the same, and `failed` says so to the reader; the compiler's state is
   * lost, so the next program gets a new one.
   */
  const attempt = async <T>(
    who: string,
    work: () => T | Promise<T>,
    failed: (message: string) => T,
  ): Promise<T> => {
    for (let fresh = false; ; fresh = true) {
      try {
        const done = await work();
        known.delete(who);
        return done;
      } catch (thrown) {
        // TeaVM's rejection is Java's object, which says nothing here.
        const said = thrown instanceof Error ? thrown.message : "";
        if (fresh) known.set(who, said);
        if (known.get(who) === said) {
          compiler = create();
          return failed(
            `${who} failed on this program${said === "" ? "" : `: ${said}`}. It may need a part of Java that is missing here.`,
          );
        }
        await reload();
      }
    }
  };

  const javac = (files: SourceFile[]): Compiled => {
    compiler.clearSourceFiles();
    compiler.clearOutputFiles();
    for (const { path, text } of files) compiler.addSourceFile(path, text);
    const diagnostics: JavacDiagnostic[] = [];
    const listener = compiler.onDiagnostic((d) =>
      diagnostics.push({
        severity: d.severity,
        fileName: d.fileName,
        message: d.message,
        startPosition: d.startPosition,
        endPosition: d.endPosition,
      }),
    );
    let ok: boolean;
    try {
      ok = compiler.compile();
    } finally {
      listener.destroy();
    }
    const classes = new Map<string, Int8Array>();
    for (const path of ok ? compiler.listOutputFiles() : []) {
      const content = compiler.getOutputFile(path);
      if (path.endsWith(".class") && content !== null) classes.set(path, content);
    }
    const mains = ok ? compiler.detectMainClasses().map((name) => name.replaceAll("/", ".")) : [];
    return { ok, files, diagnostics, classes, mains };
  };

  /** The class that starts `main` (./launcher.ts), its file and its name, or why there is none. */
  const launchers = new Map<string, Int8Array>();
  const launch = (classes: Compiled["classes"], main: string) => {
    const own = classes.get(`${main.replaceAll(".", "/")}.class`) as Int8Array;
    const method = mainOf(listClass(new Uint8Array(own)));
    if (typeof method === "string") return method;
    const { files, path, main: start } = launcher(main, method);
    const key = files.map((f) => f.text).join("");
    let content = launchers.get(key);
    if (content === undefined) {
      const made = javac(files);
      content = made.classes.get(path);
      if (content === undefined) throw new Error(made.diagnostics[0]?.message);
      launchers.set(key, content);
    }
    return { path, content, start };
  };

  const teavm = async (classes: Compiled["classes"], main: string): Promise<Linked> => {
    const starting = launch(classes, main);
    if (typeof starting === "string") return { problems: [], refused: starting };
    compiler.clearOutputFiles();
    for (const [path, content] of classes) compiler.addOutputClassFile(path, content);
    compiler.addOutputClassFile(starting.path, starting.content);
    const problems: TeaVMProblem[] = [];
    const listener = compiler.onDiagnostic((d) =>
      problems.push({
        severity: d.severity,
        message: d.message,
        file: d.fileName ?? null,
        line: d.lineNumber,
      }),
    );
    try {
      const ok = await compiler.generateWebAssembly({
        outputName: "app",
        mainClass: starting.start,
        // `assert` does nothing unless Java is told to check it.
        assertionsRemoved: true,
      });
      const output = ok ? compiler.getWebAssemblyOutputFile("app.wasm") : null;
      return output === null ? { problems } : { module: new Uint8Array(output), problems };
    } finally {
      listener.destroy();
    }
  };

  // One job at a time: a link waits in the middle, and the compiler holds one program's files.
  let queue: Promise<unknown> = Promise.resolve();
  const next = <T>(signal: AbortSignal | undefined, job: () => Promise<T>): Promise<T> => {
    const result = queue.then(() => {
      signal?.throwIfAborted();
      return job();
    });
    queue = result.catch(() => {});
    return new Promise((resolve, reject) => {
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      result.then(resolve, reject);
    });
  };

  return {
    compile(files, signal) {
      const once = (files: SourceFile[]) =>
        attempt(
          "javac",
          () => javac(files),
          (message) => ({
            ok: false,
            files,
            diagnostics: [
              { severity: "error", message, fileName: null, startPosition: -1, endPosition: -1 },
            ],
            classes: new Map(),
            mains: [],
          }),
        );
      return next(signal, async () => {
        const first = await once(files);
        const names = first.ok ? undefined : renamed(files, first.diagnostics);
        return names === undefined ? first : once(names);
      });
    },
    link: ({ classes }, main, signal) =>
      next(signal, () =>
        attempt(
          "TeaVM",
          () => teavm(classes, main),
          (message) => ({ problems: [{ severity: "error", message, file: null, line: 0 }] }),
        ),
      ),
  };
}
