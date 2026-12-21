/**
 * Loads what the two workers run: LLVM's assembler (assembler.wasm) in both, and
 * ASim (asim.js, join.ts) in the one that runs programs.
 */
import type { SimTool } from "./asim.ts";
import { Assembler, type Program } from "./assembler.ts";
import { type Machine, machineOn } from "./machine.ts";

declare function importScripts(...urls: string[]): void;

export async function loadAssembler(): Promise<Assembler> {
  const path = "assembler.wasm";
  try {
    return new Assembler(await WebAssembly.compileStreaming(fetch(path)));
  } catch {
    // A server that does not serve it as application/wasm.
    return new Assembler(await WebAssembly.compile(await (await fetch(path)).arrayBuffer()));
  }
}

export function loadMachine(): (program: Program) => Machine {
  importScripts("asim.js");
  // A `var` of a classic script is a property of the worker's global object.
  const Machine = machineOn((globalThis as unknown as { SimTool: SimTool }).SimTool);
  return (program) => new Machine(program);
}
