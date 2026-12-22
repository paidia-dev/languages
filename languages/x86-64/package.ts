/**
 * The assembler and the machine of a built package, under Node: for the checks
 * that call them directly.
 */
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { Gnu } from "./gnu.ts";
import { type CreateBlink, Machine } from "./machine.ts";
import { type CreateNasm, Nasm } from "./nasm.ts";
import type { Assembler, Program } from "./program.ts";

export interface Tools {
  assembler: Assembler;
  machine(program: Program, args?: string[]): Promise<Machine>;
}

export function open(directory: string): Tools {
  const file = (name: string) => join(resolve(directory), name);
  const module = (name: string) => new WebAssembly.Module(readFileSync(file(name)));
  // Emscripten's scripts are CommonJS modules too.
  const script = createRequire(import.meta.url);
  const blink = module("blink.wasm");
  const createBlink = script(file("blink.js")) as CreateBlink;
  return {
    assembler: existsSync(file("nasm.js"))
      ? new Nasm(script(file("nasm.js")) as CreateNasm, module("nasm.wasm"), module("linker.wasm"))
      : new Gnu(module("assembler.wasm")),
    machine: (program, args = []) => Machine.create(createBlink, blink, program, args),
  };
}
