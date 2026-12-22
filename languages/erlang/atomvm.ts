/**
 * Erlang on AtomVM: the virtual machine's own build for the web (AtomVM.js and AtomVM.wasm,
 * modules/languages/_erlang/atomvm.nix), on one thread, with OTP's library and `playground.erl`
 * in one archive (erlang.avm). A request is a call of AtomVM's own interface for JavaScript,
 * a message to a registered process that answers with a promise.
 */
import { reports } from "./crash.ts";
import type { Answer, Machine, Request, Stream } from "./machine.ts";
import { provideLocation } from "./node.ts";

/** What is used of Emscripten's module and AtomVM's additions to it. */
interface AtomVM {
  FS: { writeFile(path: string, bytes: Uint8Array): void };
  cast(process: string, message: string): void;
  call(process: string, message: string): Promise<string>;
}

/** Marks on the standard error: ready, and around what the program writes there (playground_host.erl). */
const READY = 6;
const BEGIN = 14;
const END = 15;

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
  provideLocation();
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
  let write: (stream: Stream, bytes: Uint8Array) => void = () => {};
  const decoder = new TextDecoder();

  const flushErr = () => {
    if (err.length === 0) return;
    if (inProgram) {
      write("stderr", err.take());
      return;
    }
    const found = reports(own + decoder.decode(err.take()), new Date());
    own = found.rest;
    if (found.reports !== "") write("stderr", new TextEncoder().encode(found.reports));
  };

  const module = await new Promise<AtomVM>((resolve, reject) => {
    const failed = (reason: unknown) =>
      reject(new Error(`AtomVM did not start: ${String(reason)}${own === "" ? "" : `\n${own}`}`));
    const given = {
      arguments: ["/erlang.avm"],
      locateFile: (path: string) => path,
      preRun: [() => (given as unknown as AtomVM).FS.writeFile("/erlang.avm", library)],
      stdout: (byte: number | null) => {
        if (byte === null) return;
        out.push(byte & 255);
        // A program's line is passed on whole; run.ts says how often it goes to the page.
        if (byte === 10 || out.length >= 8192) write("stdout", out.take());
      },
      stderr: (byte: number | null) => {
        if (byte === null) return;
        if (byte === READY && !inProgram) resolve(given as unknown as AtomVM);
        else if (byte === BEGIN || byte === END) {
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

  return {
    async ask(request: Request, to = () => {}): Promise<Answer> {
      write = to;
      const characters = Array.from(JSON.stringify(request));
      while (characters.length > PART)
        module.cast("playground", characters.splice(0, PART).join(""));
      const answer = await module.call("playground", characters.join(""));
      if (out.length > 0) write("stdout", out.take());
      flushErr();
      write = () => {};
      return JSON.parse(answer) as Answer;
    },
    stop: () => module.cast("playground", "stop"),
    // One thread's: it waits for a message for good, and goes with the last reference to it.
    end() {},
  };
}
