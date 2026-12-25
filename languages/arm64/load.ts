/**
 * Loads what the two workers run: LLVM's assembler (assembler.wasm) in both, and
 * ASim (asim.js, join.ts) in the one that runs programs.
 */
import type { SimTool } from "./asim.ts";
import { Assembler, type Program } from "./assembler.ts";
import { type Machine, machineOn } from "./machine.ts";

declare function importScripts(...urls: string[]): void;

export const loadAssembler = async () =>
  new Assembler(await WebAssembly.compileStreaming(fetch("assembler.wasm")));

export function loadMachine(): (program: Program) => Machine {
  importScripts("asim.js");
  // A `var` of a classic script is a property of the worker's global object.
  const Machine = machineOn((globalThis as unknown as { SimTool: SimTool }).SimTool);
  return (program) => new Machine(program);
}
