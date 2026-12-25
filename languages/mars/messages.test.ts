import { expect, test } from "vitest";
import { DIALECTS } from "./dialects.ts";
import type { Outcome } from "./execute.ts";
import { explain, explainFault } from "./messages.ts";
import type { Written } from "./memory.ts";
import { report } from "./program.ts";
import type { Program } from "./simulator.ts";

const { riscv, mips } = DIALECTS;

/** What the simulator reports of a fault at a statement, and the whole of what is said. */
test.each([
  [
    riscv,
    "jump to 0x00000000",
    "ret",
    "`ret` goes to the address in `ra`, which is 0: end a program with `li a7, 10` and `ecall`",
  ],
  [
    mips,
    "jump to 0x00000000",
    "f: jr $31",
    "`jr $ra` goes to the address in `$ra`, which is 0: end a program with `li $v0, 10` and `syscall`",
  ],
  [riscv, "jump to 0x00000000", "jr t0", "This goes to 0x00000000, where no instruction is"],
  [riscv, "jump to 0x00400100", "ret", "This goes to 0x00400100, where no instruction is"],
  [
    mips,
    "jump to 0x00000000",
    "eret",
    "`eret` goes back to where an exception interrupted the program: 0x00000000, where no instruction is",
  ],
  [
    riscv,
    "Load access fault: address out of range 0x00000008",
    "lw t0, (t1)",
    "Nothing is at the address 0x00000008",
  ],
  [mips, "Internal error", "syscall", "MARS itself failed here, and says no more"],
  [
    mips,
    "Internal error: java.lang.ArrayIndexOutOfBoundsException",
    "syscall",
    "MARS itself failed here, and says no more",
  ],
  [
    riscv,
    "Internal error: (JavaScript) RangeError: Invalid typed array length: -1",
    "ecall",
    "RARS itself failed here, and says no more",
  ],
  [
    riscv,
    "Upper bound of range cannot be negative (syscall 42)",
    "ecall",
    "The upper bound in `a1` has to be 1 or more",
  ],
  [mips, "invalid or unimplemented syscall service: 99 ", "syscall", "There is no system call 99"],
  [mips, "break instruction executed; no code given.", "divu $t0, $t1, $t2", "This divides by 0"],
  [mips, "break instruction executed; no code given.", "break", "`break` ended the program"],
  [
    mips,
    "break instruction executed; no code given.",
    "mulou $t0, $t1, $t2",
    "The product does not fit in 32 bits, and this instruction checks that; `mul` does not",
  ],
] as const)("a fault: %# %s", (dialect, message, statement, said) => {
  expect(explainFault({ by: "fault", line: 1, message }, statement, dialect)).toBe(said);
});

test("a line that is no number, and one that is empty", () => {
  const of = (typed: string) =>
    explainFault(
      { by: "fault", line: 1, message: "invalid integer input (syscall 5)", typed },
      "ecall",
      riscv,
    ).replace(/^.*, and/, "");
  expect([of("x1"), of("")]).toEqual([" this line is `x1`", " this line is empty"]);
});

test.each([
  [
    '"300" is an out-of-range value',
    ".byte 300",
    "`300` does not fit here: `.byte` takes -128 to 255",
  ],
  ['"1e40" is an out-of-range value', ".float 1e40", "`1e40` does not fit here"],
  [
    '"4294967296" is not a valid integer constant or label',
    ".word 4294967296",
    "`4294967296` does not fit here: `.word` takes -2147483648 to 4294967295",
  ],
  [
    '"09" is not a valid integer constant or label',
    ".word 09",
    "`09` is not a valid integer constant or label",
  ],
  [
    '""ab"" is not a valid integer constant or label',
    '.word "ab"',
    '`"ab"` is not a valid integer constant or label',
  ],
  [
    '"$31": operand is of incorrect type',
    "ctc1 $t0, $31",
    "`$31` cannot stand here, as an operand of `ctc1`: write `$f31`",
  ],
  [
    '"$31": operand is of incorrect type',
    "add.s $f0, $31, $f1",
    "`$31` cannot stand here, as an operand of `add.s`",
  ],
  [
    '"t0": operand is of incorrect type',
    "add t0, t1, t2",
    "`t0` cannot stand here, as an operand of `add`: a register is written `$t0`",
  ],
])("a text: %s", (message, statement, said) => {
  expect(explain(message, statement, mips)).toBe(said);
});

/** How a program ended by the simulator's word, and what is said of it: no more than that. */
test.each([
  [{ by: "exit", code: 0 }, "ok", ""],
  [{ by: "exit", code: 3 }, "error", "The program ended with exit status 3.\n"],
  [
    { by: "end" },
    "ok",
    "The program ran past its last instruction: `li a7, 10` and `ecall` end one.\n",
  ],
  [{ by: "nothing" }, "ok", "There is no instruction to start at.\n"],
  [{ by: "breakpoint" }, "ok", "Stopped by `ebreak` on line 2.\n"],
  [
    { by: "time" },
    "error",
    "The program did not end: stopped after 20 seconds and 1,234 instructions, at line 3.\n",
  ],
  [{ by: "stopped" }, "error", ""],
] as [Outcome, string, string][])("an end: %o", (outcome, status, said) => {
  const program = {
    getCompiledStatements: () => [
      { address: 0x400000, sourceLine: 2 },
      { address: 0x400004, sourceLine: 3 },
    ],
    programCounter: 0x400004,
  } as unknown as Program;
  const written = undefined as unknown as Written;
  const ran = { program, outcome, instructions: 1234, written, before: [] };
  const told = report(ran, riscv, "nop\nebreak\nnop\n", 0);
  const text = told.items.map((item) => (item.data as { text: string }).text).join("");
  expect([told.status, text]).toEqual([status, said]);
});
