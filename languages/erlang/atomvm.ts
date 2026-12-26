/**
 * Erlang on AtomVM: the virtual machine's own build for the web (AtomVM.js and AtomVM.wasm,
 * modules/languages/_erlang/atomvm.nix), on one thread, with OTP's library and `playground.erl`
 * in one archive (erlang.avm). A request is a call of AtomVM's own interface for JavaScript,
 * a message to a registered process that answers with a promise.
 */
import { reports } from "./crash.ts";
import { type Answer, Halted, type Io, type Machine, type Request } from "./machine.ts";

/** What is used of Emscripten's module and AtomVM's additions to it. */
interface AtomVM {
  FS: { writeFile(path: string, bytes: Uint8Array): void };
  cast(process: string, message: string): void;
  call(process: string, message: string): Promise<string>;
  /** Set, it leaves its stack when it is next woken (atomvm.patch). */
  ended?: boolean;
  /** Ends its wait, in which JavaScript runs. */
  wake?(): void;
}

/**
 * Marks on the standard error: ready, gone, asking for a line, and around what the program writes there
 * (playground_host.erl).
 */
const READY = 6;
const GONE = 4;
const ASKS = 5;
const BEGIN = 14;
const END = 15;

/** The processes that take messages: the one that answers, and the one that waits for a line. */
const PROCESS = "playground";
const INPUT = "playground_input";

/** AtomVM copies a message through its stack, so a long one goes in parts. */
const PART = 4096;

/** Bytes as they come, one at a time, handed on together. */
class Bytes {
  #bytes = new Uint8Array(8192);
  #length = 0;
  push(byte: number) {
    if (this.#length === this.#bytes.length) {
      const larger = new Uint8Array(2 * this.#length);
      larger.set(this.#bytes);
      this.#bytes = larger;
    }
    this.#bytes[this.#length++] = byte;
  }
  get length() {
    return this.#length;
  }
  take(): Uint8Array {
    const taken = this.#bytes.slice(0, this.#length);
    this.#length = 0;
    return taken;
  }
}

/** The loader, a function that makes a virtual machine each time, and the archive. */
let files: Promise<{ create: (module: object) => Promise<unknown>; library: Uint8Array }>;

async function load() {
  const library = new Uint8Array(await (await fetch("erlang.avm")).arrayBuffer());
  importScripts("AtomVM.js");
  const { Module } = globalThis as unknown as {
    Module: (module: object) => Promise<unknown>;
  };
  return { create: Module, library };
}

export async function startAtomVM(): Promise<Machine> {
  files ??= load();
  const { create, library } = await files;
  const out = new Bytes();
  const err = new Bytes();
  let own = "";
  let inProgram = false;
  const nobody: Io = { write: () => {} };
  let io = nobody;
  const decoder = new TextDecoder();

  const flushOut = () => {
    if (out.length > 0) io.write("stdout", out.take());
  };
  const flushErr = () => {
    if (err.length === 0) return;
    if (inProgram) {
      io.write("stderr", err.take());
      return;
    }
    const found = reports(own + decoder.decode(err.take()), new Date());
    own = found.rest;
    if (found.reports !== "") io.write("stderr", new TextEncoder().encode(found.reports));
  };

  /** Who waits, for the start or an answer, hears that the virtual machine has ended. */
  let ended: Error | undefined;
  let lose = (_: Error) => {};
  const end = (reason: Error) => {
    if (ended !== undefined) return;
    ended = reason;
    // Its own last words, "Return value: ok", are not the program's.
    flushOut();
    io = nobody;
    lose(reason);
  };

  const module = await new Promise<AtomVM>((resolve, reject) => {
    lose = reject;
    const failed = (reason: unknown) => {
      // Its last line is why, such as "Cannot handle out of memory.", without the place in its
      // source. It always says that the program's module is in no file.
      const said = own
        .replace(/^Failed load module.*\n/gm, "")
        .trim()
        .split("\n")
        .at(-1);
      end(new Halted(`AtomVM stopped: ${said?.replace(/: \/.*/, ".") || String(reason)}`));
    };
    const given = {
      arguments: ["/erlang.avm"],
      locateFile: (path: string) => path,
      preRun: [() => (given as unknown as AtomVM).FS.writeFile("/erlang.avm", library)],
      stdout: (byte: number | null) => {
        if (byte === null) return;
        // It comes byte by byte. What is there goes on when the virtual machine next suspends.
        if (out.length === 0) queueMicrotask(flushOut);
        out.push(byte & 255);
        if (out.length >= 8192) flushOut();
      },
      stderr: (byte: number | null) => {
        if (byte === null) return;
        if (byte === READY && !inProgram) resolve(given as unknown as AtomVM);
        else if (byte === GONE && !inProgram) end(new Halted(1));
        else if (byte === ASKS && !inProgram) {
          flushOut();
          io.input?.()
            .then((line) => send(INPUT, JSON.stringify(line)))
            .catch(() => {});
        } else if (byte === BEGIN || byte === END) {
          flushOut();
          flushErr();
          inProgram = byte === BEGIN;
        } else {
          err.push(byte & 255);
          if (byte === 10) flushErr();
        }
      },
      onAbort: failed,
    };
    create(given).catch(failed);
  });

  /** Sends a text to a process, and gives its answer. */
  const send = (process: string, text: string): Promise<string> => {
    const characters = Array.from(text);
    while (characters.length > PART) module.cast(process, characters.splice(0, PART).join(""));
    return module.call(process, characters.join(""));
  };

  return {
    async ask(request: Request, given = nobody): Promise<Answer> {
      io = given;
      // What it said as it started is no reason for what comes.
      own = "";
      const lost = new Promise<never>((_, reject) => {
        lose = reject;
      });
      const asked = send(PROCESS, JSON.stringify(request)).catch(() => {
        // The program ended what answers.
        throw new Halted(1);
      });
      const answer = await Promise.race([lost, asked]);
      flushOut();
      flushErr();
      io = nobody;
      return JSON.parse(answer) as Answer;
    },
    // JavaScript runs only while it is suspended, on this one thread. Woken, it leaves its stack.
    end() {
      io = nobody;
      module.ended = true;
      module.wake?.();
    },
    light: true,
  };
}
