/**
 * A line on each thing a program is written with, for hover and completion: the
 * instructions that run here, the usual directives, the registers and the
 * conditions. The words are this package's own. The behaviour check assembles
 * every form given here, and looks for help on every instruction that runs
 * (check.ts).
 */

/** Forms, separated by ` | `, and what it does. */
type Entry = [forms: string, summary: string];

/**
 * `Xd` is where the result goes. Where a form has X registers alone, W registers in their place
 * make it work on 32 bits (a shift is then by 0 to 31). Not for an address, and not `smulh`,
 * `umulh`, `adr`, `adrp`, `rev32`, `mrs`, `msr` and the loads that end in `sw`.
 */
export const INSTRUCTIONS: Record<string, Entry> = {
  // Arithmetic.
  add: [
    "Xd, Xn, Xm {, lsl #n} | Xd, Xn, #0..4095 {, lsl #12} | Xd, Xn, Wm, uxtw {#0..4}",
    "Xd = Xn + the last operand.",
  ],
  adds: ["Xd, Xn, Xm {, lsl #n} | Xd, Xn, #0..4095 {, lsl #12}", "Adds, and sets the flags."],
  adc: ["Xd, Xn, Xm", "Xd = Xn + Xm + the carry flag: the upper half of a wide sum."],
  adcs: ["Xd, Xn, Xm", "Adds with the carry flag, and sets the flags."],
  sub: [
    "Xd, Xn, Xm {, lsl #n} | Xd, Xn, #0..4095 {, lsl #12} | Xd, Xn, Wm, uxtw {#0..4}",
    "Xd = Xn - the last operand.",
  ],
  subs: ["Xd, Xn, Xm {, lsl #n} | Xd, Xn, #0..4095 {, lsl #12}", "Subtracts, and sets the flags."],
  sbc: ["Xd, Xn, Xm", "Xd = Xn - Xm - 1 + the carry flag: the upper half of a wide difference."],
  sbcs: ["Xd, Xn, Xm", "Subtracts with the carry flag, and sets the flags."],
  neg: ["Xd, Xm {, lsl #n}", "Xd = -Xm."],
  negs: ["Xd, Xm {, lsl #n}", "Negates, and sets the flags."],
  ngc: ["Xd, Xm", "Xd = -Xm - 1 + the carry flag."],
  ngcs: ["Xd, Xm", "Negates with the carry flag, and sets the flags."],
  cmp: [
    "Xn, Xm {, lsl #n} | Xn, #0..4095",
    "Compares: sets the flags as Xn - the last operand does, and keeps no result.",
  ],
  cmn: [
    "Xn, Xm {, lsl #n} | Xn, #0..4095",
    "Sets the flags as Xn + the last operand does, and keeps no result.",
  ],
  mul: ["Xd, Xn, Xm", "Xd = Xn × Xm, the low 64 bits."],
  madd: ["Xd, Xn, Xm, Xa", "Xd = Xa + Xn × Xm."],
  msub: ["Xd, Xn, Xm, Xa", "Xd = Xa - Xn × Xm. After `udiv` it gives the remainder."],
  mneg: ["Xd, Xn, Xm", "Xd = -(Xn × Xm)."],
  smull: ["Xd, Wn, Wm", "Multiplies two signed 32-bit numbers into 64 bits."],
  umull: ["Xd, Wn, Wm", "Multiplies two unsigned 32-bit numbers into 64 bits."],
  smaddl: ["Xd, Wn, Wm, Xa", "Xd = Xa + Wn × Wm, with signed 32-bit factors."],
  umaddl: ["Xd, Wn, Wm, Xa", "Xd = Xa + Wn × Wm, with unsigned 32-bit factors."],
  smsubl: ["Xd, Wn, Wm, Xa", "Xd = Xa - Wn × Wm, with signed 32-bit factors."],
  umsubl: ["Xd, Wn, Wm, Xa", "Xd = Xa - Wn × Wm, with unsigned 32-bit factors."],
  smnegl: ["Xd, Wn, Wm", "Xd = -(Wn × Wm), with signed 32-bit factors."],
  umnegl: ["Xd, Wn, Wm", "Xd = -(Wn × Wm), with unsigned 32-bit factors."],
  smulh: ["Xd, Xn, Xm", "The upper 64 bits of the signed product Xn × Xm."],
  umulh: ["Xd, Xn, Xm", "The upper 64 bits of the unsigned product Xn × Xm."],
  sdiv: [
    "Xd, Xn, Xm",
    "Xd = Xn ÷ Xm for signed numbers, rounded toward 0. A division by 0 gives 0.",
  ],
  udiv: ["Xd, Xn, Xm", "Xd = Xn ÷ Xm for unsigned numbers, rounded down. A division by 0 gives 0."],
  adr: ["Xd, label", "The address of a label."],
  adrp: [
    "Xd, label",
    "The address of the 4096-byte page that holds a label; `add Xd, Xd, :lo12:label` adds the rest. `adr` alone reaches 1 MiB.",
  ],

  // Bits.
  and: ["Xd, Xn, Xm {, lsl #n} | Xd, Xn, #bits", "The bits set in both."],
  ands: [
    "Xd, Xn, Xm {, lsl #n} | Xd, Xn, #bits",
    "The bits set in both. Sets N and Z by the result, C and V to 0.",
  ],
  tst: [
    "Xn, Xm {, lsl #n} | Xn, #bits",
    "Sets the flags as `ands` does (C and V to 0), and keeps no result.",
  ],
  orr: ["Xd, Xn, Xm {, lsl #n} | Xd, Xn, #bits", "The bits set in either."],
  orn: ["Xd, Xn, Xm {, lsl #n}", "The bits set in Xn or clear in Xm."],
  eor: ["Xd, Xn, Xm {, lsl #n} | Xd, Xn, #bits", "The bits set in exactly one of the two."],
  eon: ["Xd, Xn, Xm {, lsl #n}", "The bits that are the same in both."],
  bic: ["Xd, Xn, Xm {, lsl #n}", "Xn with the bits of Xm cleared."],
  bics: [
    "Xd, Xn, Xm {, lsl #n}",
    "Xn with the bits of Xm cleared. Sets N and Z by the result, C and V to 0.",
  ],
  mvn: ["Xd, Xm {, lsl #n}", "Every bit of Xm flipped."],
  lsl: ["Xd, Xn, #0..63 | Xd, Xn, Xm", "Shifts left, zeros come in."],
  lsr: [
    "Xd, Xn, #0..63 | Xd, Xn, Xm",
    "Shifts right, zeros come in: divides an unsigned number by a power of 2.",
  ],
  asr: ["Xd, Xn, #0..63 | Xd, Xn, Xm", "Shifts right, copies of the sign bit come in."],
  ror: [
    "Xd, Xn, #0..63 | Xd, Xn, Xm",
    "Rotates right: what leaves on the right comes in on the left.",
  ],
  extr: ["Xd, Xn, Xm, #0..63", "64 bits out of the pair Xn:Xm, from the given bit of Xm."],
  bfi: [
    "Xd, Xn, #lsb, #width",
    "Copies the low `width` bits of Xn into Xd from bit `lsb`; the other bits stay.",
  ],
  bfxil: [
    "Xd, Xn, #lsb, #width",
    "Copies `width` bits of Xn from bit `lsb` to the bottom of Xd; the other bits stay.",
  ],
  bfc: ["Xd, #lsb, #width", "Clears `width` bits of Xd from bit `lsb`."],
  bfm: ["Xd, Xn, #immr, #imms", "The general form behind `bfi` and `bfxil`."],
  sbfx: ["Xd, Xn, #lsb, #width", "`width` bits of Xn from bit `lsb`, as a signed number."],
  ubfx: ["Xd, Xn, #lsb, #width", "`width` bits of Xn from bit `lsb`, as an unsigned number."],
  sbfiz: ["Xd, Xn, #lsb, #width", "The low `width` bits of Xn, signed, moved up to bit `lsb`."],
  ubfiz: ["Xd, Xn, #lsb, #width", "The low `width` bits of Xn, unsigned, moved up to bit `lsb`."],
  sbfm: ["Xd, Xn, #immr, #imms", "The general form behind `sbfx`, `sbfiz`, `asr` and `sxtw`."],
  ubfm: ["Xd, Xn, #immr, #imms", "The general form behind `ubfx`, `ubfiz`, `lsl` and `lsr`."],
  sxtb: ["Xd, Wn", "The low byte as a signed number."],
  sxth: ["Xd, Wn", "The low 16 bits as a signed number."],
  sxtw: ["Xd, Wn", "The low 32 bits as a signed number."],
  uxtb: ["Wd, Wn", "The low byte as an unsigned number."],
  uxth: ["Wd, Wn", "The low 16 bits as an unsigned number."],
  uxtw: ["Xd, Wn", "The low 32 bits as an unsigned number."],
  clz: ["Xd, Xn", "How many zeros stand before the highest one."],
  cls: ["Xd, Xn", "How many bits after the sign bit repeat it."],
  rbit: ["Xd, Xn", "The bits in the opposite order."],
  rev: ["Xd, Xn", "The bytes in the opposite order."],
  rev16: ["Xd, Xn", "Swaps the two bytes of every 16 bits."],
  rev32: ["Xd, Xn", "Reverses the bytes of each 32-bit half."],

  // Moves.
  mov: [
    "Xd, Xm | Xd, #constant",
    "Copies a register or a constant. The constant must fit one instruction; `ldr x0, =value` takes any.",
  ],
  movz: [
    "Xd, #0..65535 {, lsl #0, 16, 32 or 48}",
    "Puts 16 bits at the given place and zeros elsewhere.",
  ],
  movk: [
    "Xd, #0..65535 {, lsl #0, 16, 32 or 48}",
    "Puts 16 bits at the given place and keeps the rest.",
  ],
  movn: [
    "Xd, #0..65535 {, lsl #0, 16, 32 or 48}",
    "Like `movz`, with every bit flipped: for negative constants.",
  ],

  // Choices without a branch.
  csel: ["Xd, Xn, Xm, cond", "Xn if the condition holds, else Xm."],
  csinc: ["Xd, Xn, Xm, cond", "Xn if the condition holds, else Xm + 1."],
  csinv: ["Xd, Xn, Xm, cond", "Xn if the condition holds, else Xm with every bit flipped."],
  csneg: ["Xd, Xn, Xm, cond", "Xn if the condition holds, else -Xm."],
  cset: ["Xd, cond", "1 if the condition holds, else 0."],
  csetm: ["Xd, cond", "All ones if the condition holds, else 0."],
  cinc: ["Xd, Xn, cond", "Xn + 1 if the condition holds, else Xn."],
  cinv: ["Xd, Xn, cond", "Xn with every bit flipped if the condition holds, else Xn."],
  cneg: ["Xd, Xn, cond", "-Xn if the condition holds, else Xn."],
  ccmp: [
    "Xn, Xm, #flags, cond | Xn, #0..31, #flags, cond",
    "Compares if the condition holds, else sets the flags to the given ones: `a && b` without a branch.",
  ],
  ccmn: [
    "Xn, Xm, #flags, cond | Xn, #0..31, #flags, cond",
    "Like `ccmp`, with `cmn` for the comparison.",
  ],

  // Branches.
  b: ["label", "Goes to the label."],
  "b.cond": ["label", "Goes to the label if the condition holds."],
  bl: ["label", "Calls: goes to the label and puts the address of the next instruction in x30."],
  blr: ["Xn", "Calls the code whose address is in Xn."],
  br: ["Xn", "Goes to the address in Xn."],
  ret: [
    "{Xn}",
    "Returns: goes to the address in x30, or in Xn. At the top level it ends the program.",
  ],
  cbz: ["Xt, label", "Goes to the label if the register is 0."],
  cbnz: ["Xt, label", "Goes to the label if the register is not 0."],
  tbz: ["Xt, #bit, label", "Goes to the label if that bit is 0."],
  tbnz: ["Xt, #bit, label", "Goes to the label if that bit is 1."],

  // Memory.
  ldr: [
    "Xt, [Xn {, #offset}] | Xt, [Xn, #step]! | Xt, [Xn], #step | Xt, [Xn, Xm {, lsl #3}] | Xt, label | Xt, =value",
    "Loads 8 bytes, or 4 into a W register. `!` moves Xn before the load, `], #step` after it. `=value` is any constant, or a label's address.",
  ],
  ldrb: [
    "Wt, [Xn {, #offset}] | Wt, [Xn], #step | Wt, [Xn, Xm]",
    "Loads a byte as an unsigned number.",
  ],
  ldrh: [
    "Wt, [Xn {, #offset}] | Wt, [Xn], #step | Wt, [Xn, Xm {, lsl #1}]",
    "Loads 2 bytes as an unsigned number.",
  ],
  ldrsb: [
    "Xt, [Xn {, #offset}] | Xt, [Xn], #step | Xt, [Xn, Xm]",
    "Loads a byte as a signed number.",
  ],
  ldrsh: [
    "Xt, [Xn {, #offset}] | Xt, [Xn], #step | Xt, [Xn, Xm {, lsl #1}]",
    "Loads 2 bytes as a signed number.",
  ],
  ldrsw: [
    "Xt, [Xn {, #offset}] | Xt, [Xn], #step | Xt, [Xn, Xm {, lsl #2}] | Xt, label",
    "Loads 4 bytes as a signed number.",
  ],
  ldur: [
    "Xt, [Xn {, #-256..255}]",
    "Loads 8 bytes, or 4 into a W register, from any offset in range.",
  ],
  ldurb: ["Wt, [Xn {, #-256..255}]", "Loads a byte as an unsigned number."],
  ldurh: ["Wt, [Xn {, #-256..255}]", "Loads 2 bytes as an unsigned number."],
  ldursb: ["Xt, [Xn {, #-256..255}]", "Loads a byte as a signed number."],
  ldursh: ["Xt, [Xn {, #-256..255}]", "Loads 2 bytes as a signed number."],
  ldursw: ["Xt, [Xn {, #-256..255}]", "Loads 4 bytes as a signed number."],
  ldp: [
    "Xa, Xb, [Xn {, #offset}] | Xa, Xb, [Xn], #step",
    "Loads two registers from neighbouring places: `ldp x29, x30, [sp], #16` pops both.",
  ],
  ldpsw: [
    "Xa, Xb, [Xn {, #offset}] | Xa, Xb, [Xn], #step",
    "Loads two signed 32-bit numbers from neighbouring places.",
  ],
  str: [
    "Xt, [Xn {, #offset}] | Xt, [Xn, #step]! | Xt, [Xn], #step | Xt, [Xn, Xm {, lsl #3}]",
    "Stores 8 bytes, or 4 from a W register. `!` moves Xn before the store, `], #step` after it.",
  ],
  strb: ["Wt, [Xn {, #offset}] | Wt, [Xn], #step | Wt, [Xn, Xm]", "Stores the low byte."],
  strh: [
    "Wt, [Xn {, #offset}] | Wt, [Xn], #step | Wt, [Xn, Xm {, lsl #1}]",
    "Stores the low 2 bytes.",
  ],
  stur: [
    "Xt, [Xn {, #-256..255}]",
    "Stores 8 bytes, or 4 from a W register, at any offset in range.",
  ],
  sturb: ["Wt, [Xn {, #-256..255}]", "Stores the low byte."],
  sturh: ["Wt, [Xn {, #-256..255}]", "Stores the low 2 bytes."],
  stp: [
    "Xa, Xb, [Xn {, #offset}] | Xa, Xb, [Xn, #step]!",
    "Stores two registers in neighbouring places: `stp x29, x30, [sp, #-16]!` pushes both.",
  ],

  // The machine.
  hlt: ["#0..65535", "Ends the program. Then `.mverify` looks at the memory."],
  brk: ["#0..65535", "Stops the program here, to look at its registers."],
  nop: ["", "Does nothing."],
  svc: [
    "#0..65535",
    "Calls Linux: the number of the call in `x8`, its arguments from `x0` on; the result comes back in `x0`, below 0 for an error. Here are `read` (63) with 0, an address and a size; `write` (64) with 1 or 2, an address and a size; `exit` (93) and `exit_group` (94) with a status.",
  ],
  mrs: [
    "Xt, console | Xt, cycles | Xt, nzcv",
    "Reads what is outside the registers. `console` is the next key, 0 if there is none; `cycles` the instructions run so far; `nzcv` the flags. `console` and `cycles` are ASim's own.",
  ],
  msr: [
    "console, Xt | nzcv, Xt",
    "Writes what is outside the registers. `console` prints the character with that number; `nzcv` sets the flags. `console` is ASim's own.",
  ],
};

/** The conditions after `b.` and at the end of `csel` and the like, after `cmp a, b`. */
export const CONDITIONS: Record<string, string> = {
  eq: "a = b (Z is 1)",
  ne: "a ≠ b (Z is 0)",
  lt: "a < b, signed",
  le: "a ≤ b, signed",
  gt: "a > b, signed",
  ge: "a ≥ b, signed",
  lo: "a < b, unsigned (C is 0)",
  ls: "a ≤ b, unsigned",
  hi: "a > b, unsigned",
  hs: "a ≥ b, unsigned (C is 1)",
  cc: "C is 0, the same as `lo`",
  cs: "C is 1, the same as `hs`",
  mi: "the result is negative (N is 1)",
  pl: "the result is not negative (N is 0)",
  vs: "the signed result did not fit (V is 1)",
  vc: "the signed result did fit (V is 0)",
  al: "always",
  nv: "always, like `al`: the manual advises against it",
};

/** Those of LLVM's directives that a program here has a use for, and this package's own two. */
export const DIRECTIVES: Record<string, Entry> = {
  // Where it goes.
  ".text": ["", "What follows goes to the code, at the start of the memory."],
  ".data": ["", "What follows goes to the data the program starts with, and may change."],
  ".bss": ["", "What follows goes to the memory that starts as 0."],
  ".section": [
    ".rodata | .text | .data | .bss",
    "What follows goes to that section. `.rodata` is data that is only read.",
  ],
  ".align": ["n", "Fills up to a multiple of 2ⁿ: with 0, or with `nop` in the code."],
  ".p2align": ["n", "Fills up to a multiple of 2ⁿ: with 0, or with `nop` in the code."],
  ".balign": ["n", "Fills up to a multiple of n, a power of 2: with 0, or with `nop` in the code."],

  // Data.
  ".byte": ["value, …", "Puts each value in 1 byte."],
  ".hword": ["value, …", "Puts each value in 2 bytes, wherever that is: align first."],
  ".short": ["value, …", "Puts each value in 2 bytes, like `.hword`."],
  ".word": ["value, …", "Puts each value in 4 bytes, wherever that is: align first."],
  ".long": ["value, …", "Puts each value in 4 bytes, like `.word`."],
  ".int": ["value, …", "Puts each value in 4 bytes, like `.word`."],
  ".quad": ["value, …", "Puts each value in 8 bytes, wherever that is: align first."],
  ".xword": ["value, …", "Puts each value in 8 bytes, like `.quad`."],
  ".ascii": [
    '"text", …',
    "Puts the text's bytes: a character past 127 has more than one, in UTF-8.",
  ],
  ".asciz": ['"text", …', "Puts the text's bytes and a 0 after them."],
  ".string": ['"text", …', "Puts the text's bytes and a 0 after them, like `.asciz`."],
  ".space": ["n | n, byte", "Leaves n bytes, all 0 or the given byte."],
  ".skip": ["n | n, byte", "Leaves n bytes, all 0 or the given byte."],
  ".zero": ["n", "Leaves n bytes of 0."],
  ".fill": ["count, size, value", "Puts a value of `size` bytes, `count` times."],
  ".org": ["address", "Fills up to that address of the section."],
  ".ltorg": ["", "Puts the constants of `ldr x0, =value` here, not at the end of the code."],

  // Names.
  ".equ": ["name, value", "Gives a value a name, as `name = value` does."],
  ".set": ["name, value", "Gives a value a name, as `name = value` does."],
  ".global": [
    "name, …",
    "Shows a name to other files. There are none here; a program starts at `_start`, else at `main`, else at its first instruction.",
  ],
  ".globl": ["name, …", "The same as `.global`."],
  ".type": ["name, %function", "Says what a name is. It changes nothing here."],
  ".size": ["name, . - name", "Says how long a function is. It changes nothing here."],

  // Text that the assembler makes.
  ".macro": [
    "name argument, …",
    "Starts a macro: the lines up to `.endm`, with `\\argument` replaced at each use.",
  ],
  ".endm": ["", "Ends a macro."],
  ".rept": ["n", "Repeats the lines up to `.endr` n times."],
  ".irp": [
    "name, value, …",
    "Repeats the lines up to `.endr` for each value, with `\\name` replaced.",
  ],
  ".endr": ["", "Ends `.rept` or `.irp`."],
  ".if": ["expression", "Assembles the lines up to `.else` or `.endif` if it is not 0."],
  ".ifdef": ["name", "Assembles the lines up to `.else` or `.endif` if the name is defined."],
  ".else": ["", "What follows is for when the condition of `.if` does not hold."],
  ".endif": ["", "Ends `.if`."],

  // This package's own.
  ".mverify": [
    "address, word, …",
    "At the end, by `hlt` or Linux's `exit`, checks that the memory from the address holds these 32-bit words. ASim's own.",
  ],
  ".cache": [
    "words, lines, ways, lru|fifo|random|cycle, writeback|writethrough",
    "Counts how often a cache of that shape would have held what the program reads and writes: `Memory` shows it. ASim's own.",
  ],
};

const SPECIAL: Record<string, string> = {
  sp: "The stack pointer. It starts at the end of an empty stack of 64 KiB, and is a multiple of 16 wherever a load or store uses it.",
  wsp: "The low 32 bits of `sp`.",
  xzr: "Always 0; what is written to it is lost.",
  wzr: "Always 0, as 32 bits; what is written to it is lost.",
  x30: "The link register, also written `lr`: `bl` puts the address to return to here.",
  lr: "The link register, `x30`: `bl` puts the address to return to here.",
  x29: "By custom the frame pointer, also written `fp`.",
  fp: "By custom the frame pointer: `x29`.",
  console:
    "`msr console, x0` prints the character with that number, `mrs x0, console` reads a key. A character past 127 is several bytes in the memory: Linux's `write` prints those. ASim's own.",
  cycles: "`mrs x0, cycles` reads how many instructions have run. ASim's own.",
  nzcv: "The flags N, Z, C and V, in the bits 31 to 28.",
};

/** What to say of an instruction, a condition, a directive or a register, or undefined. */
export function help(word: string): { forms: string[]; summary: string } | undefined {
  const name = word.toLowerCase();
  const of = (shown: string, [forms, summary]: Entry) => ({
    forms: forms.split(" | ").map((form) => `${shown} ${form}`.trim()),
    summary,
  });
  const directive = Object.hasOwn(DIRECTIVES, name) ? DIRECTIVES[name] : undefined;
  if (directive) return of(name, directive);
  const instruction = Object.hasOwn(INSTRUCTIONS, name) ? INSTRUCTIONS[name] : undefined;
  if (instruction) return of(name, instruction);
  const condition = /^b\.?([a-z]{2})$/.exec(name)?.[1];
  if (condition && Object.hasOwn(CONDITIONS, condition))
    return {
      forms: [`${name} label`],
      summary: `Goes to the label ${/^always/.test(CONDITIONS[condition] ?? "") ? "" : "if "}${CONDITIONS[condition]}.`,
    };
  if (Object.hasOwn(SPECIAL, name)) return { forms: [name], summary: SPECIAL[name] ?? "" };
  const register = /^([wx])(\d|[12]\d|30)$/.exec(name);
  if (!register) return undefined;
  const number = Number(register[2]);
  if (register[1] === "w")
    return {
      forms: [name],
      summary: `The low 32 bits of \`x${number}\`; writing them clears the rest.`,
    };
  return {
    forms: [name],
    summary:
      number <= 7
        ? "A 64-bit register. By custom it holds an argument, and `x0` the result."
        : number >= 19
          ? "A 64-bit register. By custom a function gives it back as it was."
          : "A 64-bit register. By custom a function may change it.",
  };
}

/** The words that change the last register of an instruction before it is used. */
const CHANGES: Record<string, string> = {
  ...Object.fromEntries(
    [
      ["b", "low byte", "Wm"],
      ["h", "low 16 bits", "Wm"],
      ["w", "low 32 bits", "Wm"],
      ["x", "64 bits", "Xm"],
    ].flatMap(([size, bits, m]) =>
      [
        ["sxt", "a signed"],
        ["uxt", "an unsigned"],
      ].map(([way, kind]) => [
        `${way}${size}`,
        `${m}, ${way}${size} {#n}|The ${bits} of the register before it as ${kind} number of 64 bits, then n bits up: times 2^n.`,
      ]),
    ),
  ),
  lsl: "Xm, lsl #n|The register before it, moved n bits up: times 2^n.",
  lsr: "Xm, lsr #n|The register before it, moved n bits down; zeros come in.",
  asr: "Xm, asr #n|The register before it, moved n bits down; its sign comes in.",
  ror: "Xm, ror #n|The register before it, turned n bits down.",
};

const NUMBER = {
  form: "#i, lsl #n",
  summary:
    "The number before it, moved n bits up: by 0, 16, 32 or 48 in `movz`, `movk` and `movn`, by 0 or 12 elsewhere.",
};

/**
 * What such a word does where it is no instruction, as in `add x0, x1, w2, sxtw #2`. `before` is the
 * operand before it: `lsl` moves a number too, as in `movk x0, #1, lsl #16`.
 */
export function change(
  word: string,
  before: string,
): { form: string; summary: string } | undefined {
  const name = word.toLowerCase();
  if (!/^(?:[xw](?:\d+|zr)|fp|lr)$/i.test(before)) return name === "lsl" ? NUMBER : undefined;
  if (!Object.hasOwn(CHANGES, name)) return undefined;
  const [form = "", summary = ""] = CHANGES[name]?.split("|") ?? [];
  return { form, summary };
}

/** What the operand `word` of an instruction means: a condition there, not a name. */
export function condition(word: string): string | undefined {
  const name = word.toLowerCase();
  return Object.hasOwn(CONDITIONS, name) ? CONDITIONS[name] : undefined;
}
