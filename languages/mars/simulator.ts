/**
 * The two simulators as this package uses them: RARS for RISC-V and MARS for MIPS, in the
 * maintained form of Dario Speciale's `rarsjs` and `marsjs`, compiled to JavaScript by TeaVM
 * (modules/languages/_mars). Both have the same interface but for the few members marked below.
 *
 * Both keep their state in static fields, so a module holds one program at a time. The next one
 * finds a module as if it were new: `assemble` empties the memory, `initialize` sets the rest back.
 * Only observers of the memory stay, and the count of instructions goes on.
 *
 * `load` gives a function that makes a new module, each from `simulator.js` evaluated anew. An
 * engine keeps with a script what it has learnt of its functions, above all whose fields they read.
 * Every module has classes of its own, so modules of one evaluation spoil that for each other: with
 * the second a program takes 1.6 times as long in V8, from the fifth on three times.
 */

export interface AssembleError {
  isWarning: boolean;
  message: string;
  /** 1-based, as the column is; 0 where there is none. */
  sourceLine: number;
  sourceColumn: number;
}

export interface Statement {
  address: number;
  binaryStatement: number;
  /** The instruction as it is encoded: `addi x5,x0,1` for `li t0, 1`. */
  assemblyStatement: string;
  sourceLine: number;
}

/** Why a call of `simulateWithLimit` ended, unless it threw a `RuntimeError`. */
export const STOP = { breakpoint: 0, limit: 2, exit: 3, end: 4 } as const;

export interface RuntimeError extends Error {
  /** `handler`: what a handler of this package threw, `internal`: a fault of the simulator. */
  kind: "exception" | "syscall" | "handler" | "internal";
  address: number;
  line: number | null;
}

/** What a system call asks of the page; a promise is waited for. */
export interface Handlers {
  readInt(): Promise<string>;
  readFloat(): Promise<string>;
  readDouble(): Promise<string>;
  readString(): Promise<string>;
  readChar(): Promise<string>;
  stdIn(length: number): Promise<[count: number, bytes: number[]]>;
  printString(text: string): void;
  stdOut(bytes: ArrayLike<number>): void;
  stdErr(bytes: ArrayLike<number>): void;
  sleep(ms: number): Promise<void>;
  /** The milliseconds since 1970. */
  time(): number;
  /** RARS: the milliseconds that `rdtime` reads. */
  elapsedTime(): number;
  [refused: string]: (...args: never[]) => unknown;
}

export interface Program {
  assemble(): { errors: ArrayLike<AssembleError>; hasErrors: boolean };
  /** Only after `assemble`; unless it is off, each instruction notes how to undo it. */
  setUndoEnabled(enabled: boolean): void;
  setProgramArguments(argv: string[]): void;
  initialize(startAtMain: boolean): void;
  registerHandler(name: string, handler: (...args: never[]) => unknown): void;
  simulateWithLimit(instructions: number): Promise<number>;
  /** `seen` hears of each store, one of 8 bytes as two of 4. */
  addMemoryWriteObserver(
    start: number,
    end: number,
    seen: (address: number, length: number) => void,
  ): number;
  /** Also those of earlier programs. */
  removeMemoryObservers(): void;
  /** Counted since the module was made, also those of earlier programs. */
  getInstructionsExecuted(): number;
  getCompiledStatements(): ArrayLike<Statement>;
  /** By address, length, kind (0 code, 1 data, 2 reserved), section and alignment. */
  getLayoutItems(): Int32Array;
  /** By the number that `getLayoutItems` gives. */
  getSectionNames(): ArrayLike<string>;
  getSymbolNames(): ArrayLike<string>;
  /** By address, whether it is data, whose it is and the 0-based line. */
  getSymbolValues(): Int32Array;
  getAddressOfLabel(label: string): number;
  readMemoryBytes(address: number, length: number): ArrayLike<number>;
  getRegistersValues(): ArrayLike<number>;
  readonly programCounter: number;
  readonly exitCode: number;
  /** RARS: 64 bits, as decimal numbers. */
  getRegistersValuesLong(): ArrayLike<string>;
  /** RARS: the high and the low half of each. */
  getFloatingPointRegistersValues(): ArrayLike<number>;
  /** MARS. */
  getHi(): number;
  getLo(): number;
  getCoprocessor1Values(): ArrayLike<number>;
  getConditionFlags(): ArrayLike<number>;
}

/** What `getLayoutItems` holds: instructions, data that a text gives, and room of 0. */
export const KIND = { code: 0, data: 1, reserved: 2 } as const;

/** What the assembler put into the memory, by address. */
export function layout(program: Program) {
  const sections = program.getSectionNames();
  const items = program.getLayoutItems();
  return Array.from({ length: items.length / 5 }, (_, i) => ({
    address: (items[5 * i] ?? 0) >>> 0,
    length: items[5 * i + 1] ?? 0,
    kind: items[5 * i + 2] ?? 0,
    section: sections[items[5 * i + 3] ?? 0] ?? "",
  })).sort((a, b) => a.address - b.address);
}

export interface Instruction {
  /** One of its forms: `lw t1, -100(t2)`. */
  example: string;
  /** `Load word : Reads …` */
  description: string;
  /** RARS. */
  getIsRv64Only?(): boolean;
}

/** What a program is linked with: here nothing. */
type Libraries = [string[], string[], string[], string[], string[], string[]];

export interface Simulator {
  getInstructionSet(): ArrayLike<Instruction>;
  /** RARS. */
  initializeRISCV(): void;
  /** What `getInstructionSet` gives; a program says its own width. */
  setIs64Bit(is64: boolean): void;
  makeRiscVFromFilesWithOptions(
    paths: string[],
    sources: string[],
    entry: string,
    profile: "rars",
    /** The global label to start at; empty: `initialize` says it. */
    entrySymbol: string,
    ...rest: [...libraries: Libraries, is64Bit: boolean]
  ): Program;
  /** MARS. */
  initializeMIPS(): void;
  setDelayedBranching(delayed: boolean): void;
  makeMipsFromFilesWithOptions(
    paths: string[],
    sources: string[],
    entry: string,
    profile: "mars",
    entrySymbol: string,
    ...libraries: Libraries
  ): Program;
}

/** What `simulator.js` defines: the compiled module as a function of its `exports`. */
export type Define = (exports: object) => void;

/** Gives what makes a new module, each by a `Define` of its own. */
export function modules(evaluate: () => Define): () => Simulator {
  return () => {
    const exports = {};
    evaluate()(exports);
    return exports as Simulator;
  };
}

declare function importScripts(...urls: string[]): void;

/** Loads `simulator.js` in a worker: at once for the first module, again for each further one. */
export function load(): () => Simulator {
  const evaluate = () => {
    importScripts("simulator.js");
    // A `var` of a classic script is a property of the worker's global object.
    return (globalThis as unknown as { simulator: Define }).simulator;
  };
  let first: Define | undefined = evaluate();
  return modules(() => {
    const define = first ?? evaluate();
    first = undefined;
    return define;
  });
}
