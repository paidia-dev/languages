/**
 * What this package uses of ASim (asim.js, join.ts), as types: its simulator
 * class, which machine.ts extends, and the values they share. ASim is plain
 * JavaScript in an own class hierarchy: `SimTool`, `CPUTool`, `ArmA64Assembler`,
 * `ASim`. Its assembler is in the same classes and is not used.
 */
import type { CacheShape } from "./assembler.ts";

/** An instruction as ASim decoded it. */
export interface Decoded {
  opcode: string;
  /** What runs it, by the name ASim has for the class. */
  iclass?: string;
  /** The immediate of `hlt`, `brk` and `svc`. */
  j: number | bigint;
  /** The register `br`, `blr` and `ret` read, or a load's or store's address comes from. */
  n: number;
  /** The second register it reads, and the one it writes; 32 and 33 are not the program's. */
  m?: number;
  dest?: number;
  /** The register that a load or a store moves, and the second of a pair. */
  d: number;
  e: number;
  /** What it adds to its address, and when: 1 for a pair, or 2 for a single one, is after it moved. */
  offset: bigint;
  s: number;
  osel: number;
  /** By how many bits it shifts the register that it adds, where `osel` is 4. */
  shamt: bigint;
  /** The size of what a load or store moves, by codes of the instruction. */
  x: number;
  z: number;
  handler(tool: AsimMachine, info: Decoded, display: boolean): void;
}

export interface Cache {
  /** Its shape: the words of a line, the lines of a way, the ways. */
  line_size: number;
  nlines: number;
  nways: number;
  /** 0 to 3, in the order `.cache` names them: lru, fifo, random, cycle. */
  replacement_strategy: number;
  write_back: boolean;
  fetch_hits: number;
  fetch_misses: number;
  read_hits: number;
  read_misses: number;
  write_hits: number;
  write_misses: number;
}

export interface Memory {
  /** The bytes; absent until a program is loaded. */
  memory?: DataView;
  write_bigint8(address: number, value: bigint): void;
  write_bigint16(address: number, value: bigint): void;
  write_bigint32(address: number, value: bigint): void;
  write_bigint64(address: number, value: bigint): void;
}

type Handler = (tool: AsimMachine, info: Decoded, display: boolean) => void;

/** The simulator, `SimTool.ASim`. */
export declare class AsimMachine {
  /** Builds its page into `page`, by the methods this package overrides. */
  constructor(page: object, educore: boolean);

  /** The memory a program starts with. */
  assembler_memory: DataView | undefined;
  caches: Cache[];
  /** ASim's breakpoints, by word; this package sets none. */
  source_map: unknown[];
  /** The registers x0 to x30 and, at 31, sp. */
  register_file: bigint[];
  /** The flags N, Z, C and V, from the highest bit. */
  nzcv: number;
  pc: bigint;
  /** The instructions run. */
  ncycles: number;
  memory: Memory;
  /** The instructions decoded so far, by word. */
  inst_decode: (Decoded | undefined)[];
  /** What runs each class of instructions. */
  handlers: Record<string, Handler>;
  handler_info(): void;
  emulation_initialize(): void;
  /** Loads `assembler_memory` and sets every register to 0. */
  emulation_reset(): void;
  emulation_step(display: boolean): void;
  /** The place in the memory of an address of the program. */
  va_to_phys(address: bigint): number;
  /** Decodes the word at an address into `inst_decode`. */
  disassemble(address: number, pc: bigint): unknown;
  console_output(char: string): void;
  console_input(): string | undefined;
  /** Called by `hlt`. */
  verify_memory(): void;

  // The page, all of it overridden with nothing.
  setup_gui(): void;
  left_pane_only(): void;
  process_configuration(): void;
  cpu_gui_setup(): void;
  reset_controls(): void;
  fill_in_simulator_gui(): void;
  clear_message(): void;
  clear_highlights(): void;
  next_pc(): void;
}

export interface SimTool {
  ASim: typeof AsimMachine;
  Memory: new (littleEndian: boolean) => Memory;
  Cache: new (shape: CacheShape) => Cache;
}
