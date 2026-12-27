/**
 * The Idris 2 compiler in a worker: Idris's own, with idris2-lsp and ./server/Playground.idr,
 * compiled for Chez Scheme (./chez.ts), on files in memory. It answers one message at a time,
 * before the call returns.
 *
 * One module is open at a time: `check` replaces the last one, with a directory of its own, so
 * nothing of another document is left but the libraries it read. When a message ends the
 * compiler (its memory is full), it starts afresh, and `ready` waits for that.
 */
import type { Position, Range } from "@paidia/protocol";
import type { Diagnostic } from "@paidia/worker";
import { type Chez, empty, type Files, isFull, startChez } from "./chez.ts";
import { bytesOf, type Parts } from "./parts.ts";
import { compare, lspPosition, lspRange, moduleName, utf16Range, withoutComments } from "./text.ts";

/** What `libraries.json` holds: the files of `libraries.bin`, in order, and the packages. */
interface Libraries {
  /** Path and size of each. */
  files: [string, number][];
  /** The packages a document may import from, beside `prelude` and `base`. */
  packages: string[];
}

/** The module a compiled file holds: `Data.Vect` of `idris2-<v>/base-<v>/<format>/Data/Vect.ttc`. */
const moduleOf = (path: string) =>
  /^[^/]+\/[^/]+\/\d+\/(.+)\.ttc$/.exec(path)?.[1]?.replaceAll("/", ".");

interface Message {
  id?: number;
  method?: string;
  params?: unknown;
  result?: unknown;
}

/** A name in scope, as `playground/names` gives it. */
export interface NameInScope {
  name: string;
  /** The module it is from. */
  module: string;
  sort: "constructor" | "type" | "function";
  type: string;
}

/** A name a hole can use. */
export interface Premise {
  name: string;
  type: string;
  /** How often the hole may use it at run time. */
  uses: "0" | "1" | "any";
}

export interface Hole {
  name: string;
  /** With its module. */
  fullName: string;
  type: string;
  range: Range;
  premises: Premise[];
}

/** A hole as idris2-lsp's command `metavars` gives it. */
interface Metavariable {
  name: string;
  type: string;
  location: { uri: string; range: Range };
  premises: { name: string; type: string; multiplicity: string }[];
}

const USES: Record<string, Premise["uses"]> = { Rig0: "0", Rig1: "1" };

/** A line's answer from the REPL: what it printed, or why it failed. */
export interface Answer {
  ok: boolean;
  text: string;
}

/** A program; or that the module has no `main`, or why the compiler makes none of it. */
export type Made = { program: Uint8Array } | { error: string } | "no main";

/** The compiler ended itself: its memory is full, or it failed. */
class Stopped extends Error {
  override name = "Stopped";
}

const PREFIX = "/idris2";
const HOME = "/work";

/** Where Idris leaves the text of a program, for its command `:exec` and for `:c program`. */
const SCHEME = `${HOME}/build/exec/_tmpchez_app/_tmpchez.ss`;
const SCRIPT = `${HOME}/build/exec/program`;

const STARTING = "The compiler is starting again.";

const atStart = (message: string): Diagnostic => {
  const start = { line: 0, character: 0 };
  return { range: { start, end: start }, message };
};

const fail = (why: string) => {
  throw new Stopped(`The compiler stopped: ${why}`);
};

/** The files of the package that the compiler is made of. */
interface CompilerParts extends Parts {
  /** `server.so`: the compiler, from ./server/Playground.idr. */
  server: Uint8Array;
  libraries: Uint8Array;
  index: Libraries;
}

export class Compiler {
  readonly #parts: CompilerParts;
  /** The modules a document can import. */
  readonly modules: readonly string[];
  /** While it starts, there is none. */
  #chez: Chez | undefined;
  #starting: Promise<void>;
  #received: Message[] = [];
  /** What the compiler wrote on each stream in one call. */
  #printed: [Uint8Array[], Uint8Array[]] = [[], []];
  #id = 0;
  /** The document that is loaded; without an address when the compiler stopped at it. */
  #open: { uri: string; text: string; diagnostics: Diagnostic[] } | undefined;
  /** The number the compiler gave the libraries it imports, or 0; and the names of each number. */
  #libraries = 0;
  readonly #names = new Map<number, NameInScope[]>();

  private constructor(parts: CompilerParts) {
    this.#parts = parts;
    this.modules = parts.index.files.map(([path]) => moduleOf(path)).filter((m) => m !== undefined);
    this.#starting = this.#start();
  }

  static async load(shared: Promise<Parts>): Promise<Compiler> {
    const [index, libraries, server, parts] = await Promise.all([
      fetch("libraries.json").then((r) => r.json() as Promise<Libraries>),
      bytesOf("libraries.bin"),
      bytesOf("server.so"),
      shared,
    ]);
    const compiler = new Compiler({ index, libraries, server, ...parts });
    await compiler.ready();
    return compiler;
  }

  /** Resolves when the compiler can be asked: at once, unless it has just stopped. Wait for it
      before each `check`. */
  ready(): Promise<void> {
    return this.#starting;
  }

  async #start(): Promise<void> {
    const { wasm, petite, page, server, libraries, index } = this.#parts;
    this.#open = undefined;
    this.#names.clear();
    const chez = await startChez({
      wasm,
      page,
      boots: { "petite.boot": petite },
      environment: { IDRIS2_PREFIX: PREFIX, CHEZ: "/chez", HOME: "/" },
      input: new Uint8Array(0),
      write: (stream, bytes) => this.#printed[stream - 1]?.push(bytes),
      events: {
        reply: (answer) => this.#received.push(JSON.parse(answer) as Message),
        exit: (status) => fail(`exit status ${status}`),
        crash: fail,
        error: fail,
        cannot() {},
      },
    });
    const { files } = chez;
    let at = 0;
    for (const [path, size] of index.files) {
      const file = `${PREFIX}/${path}`;
      files.mkdirTree(file.slice(0, file.lastIndexOf("/")));
      files.writeFile(file, libraries.subarray(at, at + size), { canOwn: true });
      at += size;
    }
    files.mkdirTree(HOME);
    files.chdir(HOME);
    files.writeFile("/server.so", server);
    chez.call("page-serve", "/server.so");
    files.unlink("/server.so");
    this.#chez = chez;
    this.#request("initialize", {
      processId: null,
      rootUri: null,
      capabilities: { textDocument: { hover: { contentFormat: ["markdown"] } } },
      initializationOptions: { logSeverity: "Critical" },
    });
  }

  /** Sends a message and gives what the compiler answered to it. */
  #send(message: object): Message[] {
    if (this.#chez === undefined) throw new Stopped(STARTING);
    this.#received = [];
    this.#printed = [[], []];
    try {
      this.#chez.call("page-message", JSON.stringify({ jsonrpc: "2.0", ...message }));
    } catch (error) {
      this.#chez = undefined;
      this.#starting = this.#start();
      // Who asks next gets the reason.
      this.#starting.catch(() => {});
      if (error instanceof Stopped) throw error;
      throw new Stopped(
        isFull(textOf(this.#printed[1]))
          ? "The compiler's memory is full, which is 1 GB in a page: the module is too large, or computes without end in a type."
          : `The compiler stopped: ${error}`,
      );
    }
    return [...this.#received, ...messagesIn(this.#printed[0])];
  }

  /** The answer to a request; `null` from a compiler that has stopped. */
  #request(method: string, params: unknown): unknown {
    if (this.#chez === undefined) return null;
    const id = ++this.#id;
    return this.#send({ id, method, params }).find((answer) => answer.id === id)?.result ?? null;
  }

  /** Loads a document, if it is not the one that is loaded, and gives what the compiler says. */
  check(text: string): Diagnostic[] {
    if (this.#open?.text === text) return this.#open.diagnostics;
    if (this.#chez === undefined) return [atStart(STARTING)];
    const path = `${moduleName(text).replaceAll(".", "/")}.idr`;
    let uri = `file://${HOME}/${path}`;
    let found: Diagnostic[];
    try {
      this.#write(this.#chez.files, path, text);
      const id = ++this.#id;
      const sent = this.#send({ id, method: "playground/load", params: uri });
      found = sent
        .filter((m) => m.method === "textDocument/publishDiagnostics")
        .flatMap((m) => (m.params as { diagnostics: Diagnostic[] }).diagnostics);
      this.#libraries = (sent.find((m) => m.id === id)?.result as number | null) ?? 0;
    } catch (error) {
      if (!(error instanceof Stopped)) throw error;
      found = [atStart(error.message)];
      uri = "";
    }
    const diagnostics = found.map(({ range, severity, message }) => ({
      range: utf16Range(text, range),
      severity: severity ?? 1,
      source: "idris2",
      message: message.trim(),
    }));
    this.#open = { uri, text, diagnostics: withoutRepeats(diagnostics) };
    return this.#open.diagnostics;
  }

  /** The document as the only file of a package. */
  #write(files: Files, path: string, text: string): void {
    const { packages } = this.#parts.index;
    files.chdir(HOME);
    empty(files, HOME);
    files.mkdirTree(`${HOME}/${path}`.replace(/\/[^/]*$/, ""));
    files.writeFile(
      `${HOME}/document.ipkg`,
      `package document\n${packages.length > 0 ? `depends = ${packages.join(", ")}\n` : ""}`,
    );
    files.writeFile(`${HOME}/${path}`, text);
  }

  /** The address of the open document in the compiler's answers. */
  get uri(): string {
    return this.#open?.uri ?? "";
  }

  /** The holes of the open module, in the order of the text. */
  holes(): Hole[] {
    const { text = "", uri = "" } = this.#open ?? {};
    const found = (this.#command("metavars") ?? []) as Metavariable[];
    return found
      .filter((hole) => hole.location?.uri === uri)
      .map(({ name, type, location, premises }) => ({
        name: name.replace(/^.*\.(?=[^.])/, ""),
        fullName: name,
        type,
        range: utf16Range(text, location.range),
        premises: premises.map((premise) => ({
          name: premise.name,
          type: premise.type,
          uses: USES[premise.multiplicity] ?? "any",
        })),
      }))
      .sort((a, b) => compare(a.range.start, b.range.start));
  }

  /** An editor's question about the open document, at a place of it; the answer is LSP's. */
  ask(method: string, place: { position?: Position; range?: Range }, more: object = {}): unknown {
    if (!this.#open?.uri) return null;
    const { uri, text } = this.#open;
    return this.#request(method, {
      textDocument: { uri },
      ...(place.position && { position: lspPosition(text, place.position) }),
      ...(place.range && { range: lspRange(text, place.range) }),
      ...more,
    });
  }

  #command(command: string, ...args: unknown[]): unknown {
    return this.#request("workspace/executeCommand", { command, arguments: args });
  }

  /** What the REPL answers to a line, in the open module. */
  interpret(line: string): Answer {
    try {
      const answer = this.#request("playground/interpret", line) as Answer | null;
      return answer ?? { ok: false, text: STARTING };
    } catch (error) {
      if (error instanceof Stopped) return { ok: false, text: error.message };
      throw error;
    }
  }

  /** Where the open module defines a name, if it does. */
  definition(name: string): Range | undefined {
    const symbols = (this.ask("textDocument/documentSymbol", {}) ?? []) as {
      name: string;
      kind: number;
      location: { range: Range };
    }[];
    const FUNCTION = 12;
    const found = symbols.find((symbol) => symbol.kind === FUNCTION && symbol.name === name);
    return found && utf16Range(this.#open?.text ?? "", found.location.range);
  }

  /** The names that the open module's imports bring into scope; none if an import is wrong. */
  names(): NameInScope[] {
    if (this.#libraries === 0) return [];
    let names = this.#names.get(this.#libraries);
    if (names === undefined) {
      names = (this.#request("playground/names", null) ?? []) as NameInScope[];
      this.#names.set(this.#libraries, names);
    }
    return names;
  }

  /** The program of the open module's `main`: in Scheme, which a run runs. */
  scheme(): Made {
    return this.#made(":exec", SCHEME);
  }

  /** The same in JavaScript, by Idris's other backend. */
  javascript(): Made {
    this.interpret(":set cg node");
    const made = this.#made(":c program", SCRIPT);
    this.interpret(":set cg chez");
    return made;
  }

  /** The file a command of the REPL writes for `main`. */
  #made(command: string, path: string): Made {
    const text = this.#open?.text ?? "";
    // Idris would look through every name for one like it, which takes seconds.
    if (!/\bmain\b/.test(withoutComments(text))) return "no main";
    // The module's own first, as a library may have one; then as Idris finds it, in a namespace.
    for (const main of [`${moduleName(text)}.main`, "main"]) {
      const { text: error } = this.interpret(`${command} ${main}`);
      const files = this.#chez?.files;
      try {
        const program = files?.readFile(path);
        files?.unlink(path);
        if (program) return { program };
      } catch {
        // It wrote none.
      }
      if (!error.includes(`Undefined name ${main}.`)) return { error };
    }
    return "no main";
  }
}

function joined(parts: Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

const textOf = (parts: Uint8Array[]) => new TextDecoder().decode(joined(parts));

/** idris2-lsp's messages among what the compiler printed: each follows a header with its length. */
function messagesIn(printed: Uint8Array[]): Message[] {
  const messages = [];
  // One unit for each byte, as the length counts.
  const text = Array.from(joined(printed), (byte) => String.fromCharCode(byte)).join("");
  const header = /Content-Length: (\d+)\r\n\r\n/g;
  for (let found = header.exec(text); found; found = header.exec(text)) {
    const end = header.lastIndex + Number(found[1]);
    const bytes = Uint8Array.from(text.slice(header.lastIndex, end), (c) => c.charCodeAt(0));
    messages.push(JSON.parse(new TextDecoder().decode(bytes)) as Message);
    header.lastIndex = end;
  }
  return messages;
}

/** Each message once; one without a place only if no other says the same. */
function withoutRepeats(diagnostics: Diagnostic[]): Diagnostic[] {
  const isPlaced = ({ range: { start, end } }: Diagnostic) => compare(start, end) !== 0;
  return diagnostics.filter(
    (d, i) =>
      !diagnostics.some(
        (other, j) =>
          other.message === d.message &&
          (compare(other.range.start, d.range.start) === 0
            ? j < i
            : isPlaced(other) && !isPlaced(d)),
      ),
  );
}
