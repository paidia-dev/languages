/**
 * RISC-V as RARS has it: 32 bits, with multiplication, single and double precision and some bit
 * manipulation. A program is one for 64 bits if it says so as in GNU's assembler, with
 * `.attribute arch, "rv64…"`. RARS has no such directive: it never sees the line.
 */
import {
  calls,
  type Dialect,
  DIRECTIVES,
  double,
  joined,
  type Refusal,
  range,
  single,
} from "./dialect.ts";
import { entry, mask } from "./scan.ts";
import type { Program, Simulator } from "./simulator.ts";

const FILE = "main.s";
const ATTRIBUTE = /^([ \t]*)\.attribute[ \t]+arch[ \t]*,[ \t]*"rv(32|64)[\w.]*"[ \t]*$/m;

const widthOf = (text: string): 32 | 64 =>
  ATTRIBUTE.exec(mask(text, "comments"))?.[2] === "64" ? 64 : 32;

/** `fence rw, w`: what is ordered, by the letters of the manual. RARS takes only their numbers. */
const FENCE =
  /^([ \t]*(?:[\w.$]+[ \t]*:)?[ \t]*fence[ \t]+)([iorw]+)([ \t]*,[ \t]*)([iorw]+)(?![\w.$])/gm;
const BITS: Record<string, number> = { i: 8, o: 4, r: 2, w: 1 };

/** Their numbers in the same places. */
function numbered(_: string, name: string, before: string, comma: string, after: string): string {
  const number = (letters: string) =>
    String([...letters].reduce((sum, letter) => sum | (BITS[letter] ?? 0), 0)).padStart(
      letters.length,
    );
  return name + number(before) + comma + number(after);
}

function program(simulator: Simulator, text: string, is64Bit: boolean): Program {
  const source = mask(text, "comments").replace(ATTRIBUTE, "").replace(FENCE, numbered);
  return simulator.makeRiscVFromFilesWithOptions(
    [FILE],
    [source],
    FILE,
    "rars",
    entry(text),
    [],
    [],
    [],
    [],
    [],
    [],
    is64Bit,
  );
}

/** Slips in RARS's descriptions. */
const MENDED: [RegExp, string][] = [
  [/unsinged/g, "unsigned"],
  [/Subatract/g, "Subtract"],
  [/the (larger|smaller) of f1 and f3/g, "the $1 of f2 and f3"],
  [/comparision/g, "comparison"],
  [/ {2,}/g, " "],
  [/\$t?1\b/g, "t1"],
];

/** Those of one instruction, which are another's there. */
const OWN: Record<string, [string | RegExp, string][]> = {
  sltiu: [["16-bit", "12-bit"]],
  li: [[/ : .*/, ": Set t1 to a number"]],
  ...Object.fromEntries(
    ["mul", "mulh", "mulhu", "mulhsu"].map((name) => [
      name,
      [["32 bits of t2*t3", "half of t2*t3 (32 bits, or 64 in a program for 64 bits)"]],
    ]),
  ),
  srlw: [
    ["Shift left logical", "Shift right logical"],
    ["shifting t2 left", "shifting t2 right"],
  ],
  sraw: [
    ["Shift left logical", "Shift right arithmetic"],
    ["shifting t2 left", "sign-extended shifting t2 right"],
  ],
  ...Object.fromEntries(
    ["sll", "srl", "sra"].map((name) => [
      name,
      [["low-order 5 bits of t3", "low-order 5 bits of t3, 6 in a program for 64 bits"]],
    ]),
  ),
};

export const WHOLE = [
  "zero ra sp gp tp t0 t1 t2 s0 s1 a0 a1 a2 a3 a4 a5",
  "a6 a7 s2 s3 s4 s5 s6 s7 s8 s9 s10 s11 t3 t4 t5 t6",
]
  .join(" ")
  .split(" ")
  .map((name, i) => [name, `x${i}`, ...(i === 8 ? ["fp"] : [])]);

const FLOATING = [
  "ft0 ft1 ft2 ft3 ft4 ft5 ft6 ft7 fs0 fs1 fa0 fa1 fa2 fa3 fa4 fa5",
  "fa6 fa7 fs2 fs3 fs4 fs5 fs6 fs7 fs8 fs9 fs10 fs11 ft8 ft9 ft10 ft11",
]
  .join(" ")
  .split(" ")
  .map((name, i) => [name, `f${i}`]);

const TEMPORARY = "For any value; a function that is called may change it.";
const SAVED = "For any value; a function that is called puts it back before it returns.";

export const riscv: Dialect = {
  id: "riscv",
  tool: "rars",
  prepare: (simulator) => simulator.initializeRISCV(),
  make: (simulator, text) => program(simulator, text, widthOf(text) === 64),
  width: widthOf,
  refuse(text) {
    const lines = mask(text, "comments").split("\n");
    const taken = lines.findIndex((line) => ATTRIBUTE.test(line));
    return lines.flatMap((line, at): Refusal[] =>
      /^\s*\.attribute\b/.test(line) && at !== taken
        ? [
            {
              line: at,
              message:
                '`.attribute` says here only which program it is: `.attribute arch, "rv64gc"`, once, is one for 64 bits',
            },
          ]
        : [],
    );
  },
  other: (simulator, text) => (widthOf(text) === 64 ? undefined : program(simulator, text, true)),
  advice: 'This is for 64 bits: `.attribute arch, "rv64gc"` at the top makes a program one',
  instructions(simulator) {
    simulator.setIs64Bit(true);
    return Array.from(simulator.getInstructionSet(), (instruction) => {
      const example = instruction.example.trim();
      let { description } = instruction;
      for (const [slip, right] of [...MENDED, ...(OWN[/^\S+/.exec(example)?.[0] ?? ""] ?? [])])
        description = description.replace(slip, right);
      return { example, description, other: instruction.getIsRv64Only?.() ?? false };
    });
  },
  exit: "`li a7, 10` and `ecall`",
  back: "ret",
  returns: /\bret\b|\bjr\s+(?:ra|x1)\b|\bjalr\s+(?:zero|x0)\b.*\b(?:ra|x1)\b/,
  link: "ra",
  call: /^(?:li\s+(?:a7|x17)\s*,|addi\s+(?:a7|x17)\s*,\s*(?:zero|x0)\s*,)$/,
  calls: calls({
    a: ["a0", "a1", "a2"],
    result: "a0",
    float: "fa0",
    floatResult: "fa0",
    digits: (of32) => `${of32} digits, or ${2 * of32} in a program for 64 bits`,
    numbers: { read: 63, write: 64, exit: 93 },
  }),
  directives: {
    ...DIRECTIVES,
    ".dword": {
      forms: [".dword 1, 2"],
      summary:
        "Numbers of 8 bytes each, at an address that is a multiple of 4: with `.align 3` above, of 8.",
    },
    ".attribute": {
      forms: ['.attribute arch, "rv64gc"'],
      summary: "Makes this a program for 64 bits. Without it, it is one for 32 bits.",
    },
  },
  registers: {
    zero: "Always 0.",
    ra: "The address to go back to: `call` and `jal` set it, `ret` goes there.",
    sp: "The stack pointer: the lowest address in use of the stack, which grows down.",
    gp: "The global pointer: an address amid the data.",
    tp: "The thread pointer, which is not used here.",
    ...range("t", 0, 6, TEMPORARY),
    ...range("s", 0, 11, SAVED),
    ...range("a", 0, 1, "An argument of a function, and its result."),
    ...range("a", 2, 6, "An argument of a function."),
    a7: "An argument of a function. For `ecall`, the number of the system call.",
    ...range("ft", 0, 11, TEMPORARY),
    ...range("fs", 0, 11, SAVED),
    ...range("fa", 0, 1, "An argument of a function, and its result."),
    ...range("fa", 2, 7, "An argument of a function."),
    fcsr: "How floating-point results are rounded (`frm`), and what went wrong (`fflags`).",
    frm: "How floating-point results are rounded: 0 to the nearest, 1 towards 0, 2 down, 3 up.",
    fflags:
      "What went wrong in a floating-point instruction: 1 inexact, 2 too small, 4 too large, 8 a division by 0, 16 invalid.",
    cycle: "The instructions so far: here each takes one cycle.",
    instret: "The instructions so far.",
    time: "A clock.",
  },
  whole: WHOLE,
  floating: FLOATING,
  bits: (run) => Array.from(run.getRegistersValuesLong(), (v) => BigInt.asUintN(64, BigInt(v))),
  floatingColumns: ["Hexadecimal", "Value", "Precision"],
  floatingCells(run) {
    const halves = run.getFloatingPointRegistersValues();
    return FLOATING.map((_, i) => {
      const high = halves[2 * i] ?? 0;
      const low = halves[2 * i + 1] ?? 0;
      const digits = [high, low].map((half) => (half >>> 0).toString(16).padStart(8, "0")).join("");
      // A single-precision number has ones above it.
      const value = high === -1 ? [single(low), "single"] : [double(high, low), "double"];
      return { zero: high === 0 && low === 0, cells: [`0x${digits}`, ...value] };
    });
  },
  floatingValue: ([bits = "", value = ""]) => [value, bits],
  floatingBits(run) {
    const halves = run.getFloatingPointRegistersValues();
    return FLOATING.map((_, i) => {
      const high = halves[2 * i] ?? 0;
      // A single-precision number has ones above it.
      return { bits: joined(high, halves[2 * i + 1] ?? 0), width: high === -1 ? 32 : 64 };
    });
  },
  branches: /^(b\w+|jal)$/,
  // None.
  jumps: /^$/,
  target: (address, distance) => address + distance,
  rest: () => [],
};
