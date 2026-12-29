/**
 * What tells the RISC-V package from the MIPS one; the rest of languages/mars is one for both.
 * Below it, what the two dialects share: most directives, the calls that print and read, and how
 * a floating-point number is shown.
 */
import type { StateCell } from "@paidia/protocol";
import type { Instruction, Program, Simulator } from "./simulator.ts";

export type Cell = string | number;

/** What a register for floating-point numbers holds: one of double or single precision, or a whole one. */
export type Precision = "d" | "s" | "w";

export interface Help {
  forms: string[];
  summary: string;
  /** Whether only the program that `Dialect.other` makes has it. */
  other?: boolean;
}

/** A problem that the simulator has no message for; `line` is 0-based. */
export interface Refusal {
  line: number;
  message: string;
}

/** A register as a text may name it: the usual name first. */
export type Names = string[];

export interface Dialect {
  id: "riscv" | "mips";
  /** The simulator: the `source` of its diagnostics. */
  tool: "rars" | "mars";
  /** Prepares a new simulator, or one that has had a program. */
  prepare(simulator: Simulator): void;
  /** The program of a text, not assembled yet. */
  make(simulator: Simulator, text: string): Program;
  /** The bits of a register. */
  width(text: string): 32 | 64;
  /** What the text asks for and does not get. */
  refuse(text: string): Refusal[];
  /** The same, for what only the assembled program shows. */
  refuseCode?(program: Program, text: string): Refusal[];
  /** Another program, which may take a line that this one refuses. */
  other?(simulator: Simulator, text: string): Program | undefined;
  /** What to say of a line that only that one takes, in a text that is not one. */
  advice?: string;
  /** Every instruction with the simulator's own description, mended. */
  instructions(
    simulator: Simulator,
  ): (Pick<Instruction, "example" | "description"> & Pick<Help, "other">)[];
  /** What ends a program, for a message. */
  exit: string;
  /** What goes back to a caller, every way to write it, and the register it goes by. */
  back: string;
  returns: RegExp;
  link: string;
  /** A statement up to the number of a system call. */
  call: RegExp;
  calls: Record<number, Help>;
  directives: Record<string, Help>;
  /** What each register is for, by its usual name. */
  registers: Record<string, string>;
  /** The registers for whole numbers and for floating-point ones, by their numbers. */
  whole: Names[];
  floating: Names[];
  /** The bits of the first ones. */
  bits(program: Program): bigint[];
  /** The columns after the name, and what stands there. */
  floatingColumns: string[];
  floatingCells(program: Program): { zero: boolean; cells: Cell[] }[];
  /** Their bits: 32, or 64 where a number of double precision is in it, or in it and the next one. */
  floatingBits(program: Program): { bits: bigint; width: 32 | 64 }[];
  /** What an encoded instruction puts into which of them, where the bits do not tell. */
  puts?(statement: string): { register: number; what: Precision } | undefined;
  /** The two halves of a product, and the flags of a comparison. */
  more?(program: Program): { halves: [name: string, bits: bigint][]; flags: StateCell[] };
  /** The encoded branches that hold a distance, the jumps that hold an address. */
  branches: RegExp;
  jumps: RegExp;
  /** Where a branch at `address` goes. */
  target(address: number, distance: number): number;
  /** What else a run leaves: counters and flags. */
  rest(program: Program, text: string): [name: string, value: Cell][];
}

export const hex = (value: bigint | number, digits = 8): string =>
  `0x${value.toString(16).padStart(digits, "0")}`;

const both = new DataView(new ArrayBuffer(8));

/** A number as JSON has it, or as text: JSON has no infinity, no NaN and no -0. */
const shown = (value: number): Cell =>
  Object.is(value, -0) ? "-0.0" : Number.isFinite(value) ? value : String(value);

/** 32 bits as a single-precision number, in the fewest digits that name it. */
export function single(bits: number): Cell {
  both.setInt32(0, bits);
  const value = both.getFloat32(0);
  for (let digits = 1; digits < 9; digits++) {
    const short = Number(value.toPrecision(digits));
    if (Math.fround(short) === value) return shown(short);
  }
  return shown(Number(value.toPrecision(9)));
}

export function double(high: number, low: number): Cell {
  both.setInt32(0, high);
  both.setInt32(4, low);
  return shown(both.getFloat64(0));
}

/** Two halves as 64 bits. */
export const joined = (high: number, low: number): bigint =>
  (BigInt(high >>> 0) << 32n) | BigInt(low >>> 0);

/** The directives that both simulators have. */
export const DIRECTIVES: Record<string, Help> = {
  ".data": { forms: [".data"], summary: "What follows is data: labels and values in the memory." },
  ".text": { forms: [".text"], summary: "What follows is the program: instructions." },
  ".globl": {
    forms: [".globl main"],
    summary: "Makes a label global. A program starts at a global `main`, if it has one.",
  },
  ".global": { forms: [".global main"], summary: "The same as `.globl`." },
  ".word": {
    forms: [".word 1, 2, label", ".word 0:8"],
    summary:
      "Numbers or addresses of 4 bytes each, at an address that is a multiple of 4. `0:8` is eight times 0.",
  },
  ".half": {
    forms: [".half 1, 2"],
    summary: "Numbers of 2 bytes each, at an address that is a multiple of 2.",
  },
  ".byte": { forms: [".byte 1, 'a'"], summary: "Numbers or characters of 1 byte each." },
  ".float": {
    forms: [".float 1.5, -2e3"],
    summary: "Floating-point numbers of 4 bytes each, single precision.",
  },
  ".double": {
    forms: [".double 1.5, -2e3"],
    summary: "Floating-point numbers of 8 bytes each, double precision.",
  },
  ".ascii": { forms: ['.ascii "text"'], summary: "The bytes of a text, without an end." },
  ".asciz": { forms: ['.asciz "text"'], summary: "The bytes of a text, and a 0 that ends it." },
  ".string": { forms: ['.string "text"'], summary: "The same as `.asciz`." },
  ".space": { forms: [".space 40"], summary: "So many bytes of 0." },
  ".zero": { forms: [".zero 40"], summary: "The same as `.space`." },
  ".align": {
    forms: [".align 2"],
    summary:
      "Goes on at the next address that is a multiple of 2 to this power: 2 for a word, 3 for a double.",
  },
  ".balign": {
    forms: [".balign 4"],
    summary: "Goes on at the next address that is a multiple of this number.",
  },
  ".eqv": {
    forms: [".eqv NAME, 10"],
    summary: "Gives a name to a number, or to any text, which it stands for from here on.",
  },
  ".macro": {
    forms: [".macro name (%a, %b)"],
    summary: "Starts a macro, which `.end_macro` ends. `name (…)` then puts its lines there.",
  },
  ".end_macro": { forms: [".end_macro"], summary: "Ends the macro that `.macro` started." },
  ".section": {
    forms: [".section .data", ".section .rodata", ".section .text"],
    summary: "What follows is data, or for `.text` the program.",
  },
  ".bss": { forms: [".bss"], summary: "What follows is data, for places that start at 0." },
  ".comm": {
    forms: [".comm name, 40"],
    summary: "A label with so many bytes of 0.",
  },
};

/** The registers of a system call. */
interface Places {
  a: [string, string, string];
  result: string;
  float: string;
  floatResult: string;
  /** The digits of a register in binary, or in hexadecimal. */
  digits(of32: number): string;
  /** Whose numbers are not the same in both. */
  numbers: { read: number; write: number; exit: number };
}

/** The system calls that work here. */
export function calls(places: Places): Record<number, Help> {
  const { result, float, floatResult, digits, numbers } = places;
  const [a0, a1, a2] = places.a;
  const call = (name: string, summary: string): Help => ({ forms: [name], summary });
  return {
    1: call("PrintInt", `Prints the number in \`${a0}\`.`),
    2: call("PrintFloat", `Prints the single-precision number in \`${float}\`.`),
    3: call("PrintDouble", `Prints the double-precision number in \`${float}\`.`),
    4: call("PrintString", `Prints the text at the address in \`${a0}\`, up to its byte 0.`),
    5: call(
      "ReadInt",
      `Reads a line of the input, a whole number from -2147483648 to 2147483647, into \`${result}\`.`,
    ),
    6: call(
      "ReadFloat",
      `Reads a line of the input, a number, into \`${floatResult}\`, single precision.`,
    ),
    7: call(
      "ReadDouble",
      `Reads a line of the input, a number, into \`${floatResult}\`, double precision.`,
    ),
    8: call(
      "ReadString",
      `Reads a line of the input to the address in \`${a0}\`, with its line feed and a 0. That place has as many bytes as \`${a1}\` says; what does not fit is lost.`,
    ),
    9: call("Sbrk", `Takes \`${a0}\` more bytes of memory: their address is in \`${result}\`.`),
    10: call("Exit", "Ends the program."),
    11: call("PrintChar", `Prints the character whose code is in the low 8 bits of \`${a0}\`.`),
    12: call(
      "ReadChar",
      `Reads one character of the input: its whole code, in \`${result}\`, of which \`PrintChar\` prints the low 8 bits. A line ends with 10, the line feed.`,
    ),
    30: call(
      "Time",
      `The milliseconds since 1970: the low 32 bits in \`${a0}\`, the high ones in \`${a1}\`.`,
    ),
    32: call("Sleep", `Waits for as many milliseconds as \`${a0}\` says.`),
    34: call("PrintIntHex", `Prints \`${a0}\` in hexadecimal, ${digits(8)}.`),
    35: call("PrintIntBinary", `Prints \`${a0}\` in binary, ${digits(32)}.`),
    36: call("PrintIntUnsigned", `Prints \`${a0}\` as a number without a sign.`),
    40: call(
      "RandSeed",
      `Starts the random numbers of the generator \`${a0}\`, any number, at the seed in \`${a1}\`: they are then the same in each run.`,
    ),
    41: call("RandInt", `A random number of the generator \`${a0}\`, any number, in \`${a0}\`.`),
    42: call(
      "RandIntRange",
      `A random number of the generator \`${a0}\`, any number, from 0 to below \`${a1}\`, in \`${a0}\`.`,
    ),
    43: call(
      "RandFloat",
      `A random number of the generator \`${a0}\` from 0 to below 1 in \`${floatResult}\`, single precision.`,
    ),
    44: call(
      "RandDouble",
      `A random number of the generator \`${a0}\` from 0 to below 1 in \`${floatResult}\`, double precision.`,
    ),
    [numbers.read]: call(
      "Read",
      `Reads at most \`${a2}\` bytes of a line of the input to the address in \`${a1}\`; \`${a0}\` is 0, the input. \`${result}\` is how many it read: 0 at the end, -1 for an error, such as a negative length.`,
    ),
    [numbers.write]: call(
      "Write",
      `Prints \`${a2}\` bytes from the address in \`${a1}\`; \`${a0}\` is 1, the output, or 2, the errors. \`${result}\` is how many it printed, -1 for an error, such as a negative length.`,
    ),
    [numbers.exit]: call(
      "Exit2",
      `Ends the program with the code in \`${a0}\`: another than 0 says that it failed.`,
    ),
  };
}

/** `t0` to `t6`, each for `summary`. */
export const range = (prefix: string, from: number, to: number, summary: string) =>
  Object.fromEntries(
    Array.from({ length: to - from + 1 }, (_, i) => [`${prefix}${from + i}`, summary]),
  );
