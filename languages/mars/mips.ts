/**
 * MIPS as MARS has it: 32 bits, with single and double precision. A branch takes effect at once,
 * unless the program asks for delay slots as in GNU's assembler, with `.set noreorder`: then MARS
 * runs the instruction after each branch first. It does so for a whole program or not at all.
 */
import {
  type Cell,
  calls,
  type Dialect,
  DIRECTIVES,
  double,
  hex,
  joined,
  type Precision,
  type Refusal,
  range,
  single,
} from "./dialect.ts";
import { entry, mask } from "./scan.ts";

const FILE = "main.s";

/** What each line says of delay slots: the branches it has, and whether `.set noreorder` holds. */
function delays(text: string): { line: number; branch: boolean; delayed: boolean }[] {
  let delayed = false;
  const pushed: boolean[] = [];
  return mask(text)
    .split("\n")
    .map((source, line) => {
      const statement = source.replace(/^\s*[\w.$]+\s*:/, "");
      const option = /^\s*\.set\s+(\w+)/.exec(statement)?.[1];
      if (option === "noreorder") delayed = true;
      if (option === "reorder") delayed = false;
      if (option === "push") pushed.push(delayed);
      if (option === "pop") delayed = pushed.pop() ?? false;
      return { line, delayed, branch: /^\s*(?:b(?!reak\b)|j)\w*(?=\s|$)/.test(statement) };
    });
}

const NAMES = [
  "$zero $at $v0 $v1 $a0 $a1 $a2 $a3 $t0 $t1 $t2 $t3 $t4 $t5 $t6 $t7",
  "$s0 $s1 $s2 $s3 $s4 $s5 $s6 $s7 $t8 $t9 $k0 $k1 $gp $sp $fp $ra",
]
  .join(" ")
  .split(" ");

const TEMPORARY = "For any value; a function that is called may change it.";
const SAVED = "For any value; a function that is called puts it back before it returns.";

export const mips: Dialect = {
  id: "mips",
  tool: "mars",
  prepare: (simulator) => simulator.initializeMIPS(),
  make(simulator, text) {
    simulator.setDelayedBranching(delays(text).some(({ delayed }) => delayed));
    return simulator.makeMipsFromFilesWithOptions(
      [FILE],
      [text],
      FILE,
      "mars",
      entry(text),
      [],
      [],
      [],
      [],
      [],
      [],
    );
  },
  width: () => 32,
  refuse(text) {
    const lines = delays(text);
    if (!lines.some(({ delayed }) => delayed)) return [];
    return lines
      .filter(({ branch, delayed }) => branch && !delayed)
      .map(
        ({ line }): Refusal => ({
          line,
          message:
            "This branch has a delay slot here too: `.set noreorder` holds for the whole program. Write it above the first branch, with no `.set reorder` before the last one",
        }),
      );
  },
  refuseCode(program, text) {
    if (!delays(text).some(({ delayed }) => delayed)) return [];
    const statements = Array.from(program.getCompiledStatements());
    return statements.flatMap(({ assemblyStatement, sourceLine }, i): Refusal[] => {
      const [first, second] = [statements[i + 1]?.sourceLine, statements[i + 2]?.sourceLine];
      return /^\s*(?:b(?!reak\b)|j)/.test(assemblyStatement) &&
        first !== undefined &&
        first !== sourceLine &&
        first === second
        ? [
            {
              line: first - 1,
              message:
                "This stands for more than one instruction, and only the first is in the delay slot of the branch above: write it above the branch, and `nop` here",
            },
          ]
        : [];
    });
  },
  instructions: (simulator) =>
    Array.from(simulator.getInstructionSet(), ({ example, description }) => ({
      example,
      description: description.replace(
        "See the Help menu for the full list.",
        "Completion lists them after `li $v0,`.",
      ),
    })),
  exit: "`li $v0, 10` and `syscall`",
  back: "jr $ra",
  returns: /\bjr\s+\$(?:ra|31)\b/,
  link: "$ra",
  call: /^(?:li\s+\$(?:v0|2)\s*,|(?:addiu?|ori)\s+\$(?:v0|2)\s*,\s*\$(?:zero|0)\s*,)$/,
  calls: calls({
    a: ["$a0", "$a1", "$a2"],
    result: "$v0",
    float: "$f12",
    floatResult: "$f0",
    digits: (of32) => `${of32} digits`,
    numbers: { read: 14, write: 15, exit: 17 },
  }),
  directives: {
    ...DIRECTIVES,
    ".asciiz": { forms: ['.asciiz "text"'], summary: "The bytes of a text, and a 0 that ends it." },
    ".set": {
      forms: [".set noreorder"],
      summary:
        "Gives every branch and jump of the program a delay slot: the instruction after it runs first.",
    },
    ".ktext": {
      forms: [".ktext 0x80000180"],
      summary: "What follows is the program that runs when a fault happens.",
    },
    ".kdata": { forms: [".kdata"], summary: "What follows is data for the program at `.ktext`." },
  },
  registers: {
    $zero: "Always 0.",
    $at: "For the assembler, which needs it for the longer instructions it writes out.",
    ...range("$v", 0, 1, "The result of a function."),
    ...range("$a", 0, 3, "An argument of a function, or of a system call."),
    ...range("$t", 0, 9, TEMPORARY),
    ...range("$s", 0, 7, SAVED),
    ...range("$k", 0, 1, "For the program at `.ktext`."),
    $gp: "The global pointer: an address amid the data.",
    $sp: "The stack pointer: the lowest address in use of the stack, which grows down.",
    $fp: "The frame pointer: where a function's part of the stack begins.",
    $ra: "The address to go back to: `jal` sets it, `jr $ra` goes there.",
    ...range(
      "$f",
      0,
      31,
      "A single-precision number, or half of a double: a double is in two, of which the first has an even number.",
    ),
    $v0: "The result of a function. For `syscall`, the number of the system call.",
  },
  whole: NAMES.map((name, i) => [name, `$${i}`]),
  floating: Array.from({ length: 32 }, (_, i) => [`$f${i}`]),
  bits: (run) => Array.from(run.getRegistersValues(), (v) => BigInt.asUintN(32, BigInt(v))),
  floatingColumns: ["Hexadecimal", "Single", "Double, with the next"],
  floatingCells(run) {
    const bits = run.getCoprocessor1Values();
    return Array.from({ length: 32 }, (_, i) => {
      const own = bits[i] ?? 0;
      const next = bits[i + 1] ?? 0;
      return {
        zero: own === 0 && (i % 2 === 1 || next === 0),
        // The first of a pair has the low half.
        cells: [hex(own >>> 0), single(own), i % 2 === 0 ? double(next, own) : ""],
      };
    });
  },
  floatingBits(run) {
    const bits = run.getCoprocessor1Values();
    // A double is in two of them, the low half in the first.
    return Array.from({ length: 32 }, (_, i) => ({
      bits: joined(i % 2 === 0 ? (bits[i + 1] ?? 0) : 0, bits[i] ?? 0),
      width: 32,
    }));
  },
  puts(statement) {
    const [, name = "", first, second] =
      /^(\S+)\s+\$f?(\w+)(?:,\$f(\d+))?/.exec(statement.trim()) ?? [];
    if (name === "mtc1") return { register: Number(second), what: "w" };
    // `cvt.d.w` makes a double of a whole number.
    const what = { lwc1: "s", ldc1: "d" }[name] ?? /^(?!c\.)[a-z]+\.([dsw])/.exec(name)?.[1];
    return what ? { register: Number(first), what: what as Precision } : undefined;
  },
  more: (run) => ({
    halves: [
      ["hi", BigInt(run.getHi())],
      ["lo", BigInt(run.getLo())],
    ],
    flags: Array.from(run.getConditionFlags(), (flag, i) => ({
      name: `flag ${i}`,
      value: String(flag),
    })),
  }),
  branches: /^b(?!reak)\w+$/,
  jumps: /^j(al)?$/,
  target: (address, distance) => address + 4 + 4 * distance,
  rest(run, text) {
    const flags = Array.from(run.getConditionFlags(), Number);
    const code = mask(text);
    return [
      ["hi", hex(run.getHi() >>> 0)],
      ["lo", hex(run.getLo() >>> 0)],
      ...(/(?<![\w.$])(?:c\.\w+\.[sd]|bc1[tf]|mov[tf])\b/.test(code) || flags.some((f) => f !== 0)
        ? flags
            .map((flag, i): [string, Cell] => [`flag ${i}`, flag])
            .filter(([, flag], i) => i === 0 || flag !== 0)
        : []),
    ];
  },
};
