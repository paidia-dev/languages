/**
 * Loads what the two workers run: an assembler in both (NASM, or LLVM's for the
 * GNU syntax, as config.json says), and Blink in the one that runs programs.
 */
import type { OutputDecl } from "@paidia/protocol";
import { Gnu } from "./gnu.ts";
import { type CreateBlink, Machine } from "./machine.ts";
import { type CreateNasm, Nasm } from "./nasm.ts";
import type { Assembler, Program, Syntax } from "./program.ts";

declare function importScripts(...urls: string[]): void;

/** What modules/languages/x86-64.nix writes into config.json. */
export interface Config {
  syntax: Syntax;
  outputs: OutputDecl[];
}

export const loadConfig = async (): Promise<Config> => (await fetch("config.json")).json();

async function compile(path: string): Promise<WebAssembly.Module> {
  try {
    return await WebAssembly.compileStreaming(fetch(path));
  } catch {
    // A server that does not serve it as application/wasm.
    return WebAssembly.compile(await (await fetch(path)).arrayBuffer());
  }
}

/** A script's `var` is a property of the worker's global object. */
function script<T>(path: string, name: string): T {
  importScripts(path);
  return (globalThis as unknown as Record<string, T>)[name] as T;
}

export async function loadAssembler(syntax: Syntax): Promise<Assembler> {
  if (syntax === "gnu") return new Gnu(await compile("assembler.wasm"));
  const modules = [compile("nasm.wasm"), compile("linker.wasm")] as const;
  const create = script<CreateNasm>("nasm.js", "createNasm");
  return new Nasm(create, await modules[0], await modules[1]);
}

export type MakeMachine = (program: Program, args: string[]) => Promise<Machine>;

export async function loadMachine(): Promise<MakeMachine> {
  const module = compile("blink.wasm");
  const create = script<CreateBlink>("blink.js", "createBlink");
  const blink = await module;
  return (program, args) => Machine.create(create, blink, program, args);
}
