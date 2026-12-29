/**
 * Checks what the RISC-V and the MIPS package do beyond the conformance kit's checks, under
 * Node.js in the world the sandbox frame gives a worker. Run by the `<id>-behaviour` checks:
 *
 *   node languages/mars/check.ts <package-dir>
 *
 * The kit proves the workers answer; this proves what they answer: the five outputs of one run,
 * the reader's input, every system call, each way a program ends, runs at the same time and one
 * after the other, what is said of a text that does not assemble, and that the help and the grammar
 * cover every instruction. Whether the instructions do what they should is reference.ts's.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInThisContext } from "node:vm";
import { startPackage } from "@paidia/core/conformance";
import { type Grammar, Highlighter } from "@paidia/core/highlight";
import { type Item, type Range, TRACE_KIND } from "@paidia/protocol";
import { assemble } from "./assemble.ts";
import type { Dialect } from "./dialect.ts";
import { DIALECTS } from "./dialects.ts";
import { execute } from "./execute.ts";
import { instructions } from "./help.ts";
import { memory } from "./memory.ts";
import { report, run as runProgram } from "./program.ts";
import { listing } from "./show.ts";
import { type Define, modules, STOP } from "./simulator.ts";
import { stepMarks } from "../steps.ts";
import { stepText, type TraceData } from "../trace.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: check.ts <package-dir>");

const { dialect: id } = JSON.parse(readFileSync(join(dir, "config.json"), "utf8")) as {
  dialect: Dialect["id"];
};
const dialect = DIALECTS[id];
const riscv = id === "riscv";

/** What only one of the two has. */
const either = <T>(ofRiscv: T, ofMips: T): T => (riscv ? ofRiscv : ofMips);

/**
 * A program in RISC-V's words, in those of the dialect. Two lines are neither's: `take` puts what
 * a call read where the next one prints from, and `takef` does so for a number with a point.
 */
const NUMBERS: Record<string, string> = { 63: "14", 64: "15", 93: "17" };
const local = (text: string): string =>
  riscv
    ? text.replace(/^takef?$/gm, "nop")
    : text
        .replace(/^take$/gm, "move a0, $$v0")
        .replace(/^takef$/gm, "mov.d $$f12, $$f0")
        .replace(/\ba7, (\d+)/g, (_, n) => `$v0, ${NUMBERS[n] ?? n}`)
        .replace(/\becall\b/g, "syscall")
        .replace(/\bcall\b/g, "jal")
        .replace(/\bmv\b/g, "move")
        .replace(/\bret\b/g, "jr $$ra")
        .replace(/(?<![\w.$"'%])(a[0-3]|t[0-7]|s[0-7]|sp)(?![\w:])/g, "$$$1");
const EXIT = "li a7, 10\necall\n";

const workers = await startPackage(dir, { roles: ["outputs"], variant: 0 });
/** The same on a page that can ask the reader while a program runs: these are the reader's lines. */
const asking = await startPackage(dir, {
  roles: ["outputs"],
  variant: 0,
  features: { input: ["typed", "later"] },
});

const unhandled: unknown[] = [];
process.on("unhandledRejection", (error) => unhandled.push(error));

interface Produced {
  status: string;
  stdout: string;
  stderr: string;
  problems: { range: Range; message: string }[];
  /** Each table's rows, joined by spaces. */
  tables: string[][];
  /** Each step as its title, its table's rows and its texts. */
  steps: string[];
  /** What points where after each step, and whose places the stack has. */
  marks: string[][];
  more: boolean;
  text: string;
}

interface Given {
  stdin?: string;
  argv?: string[];
  firstLine?: number;
  signal?: AbortSignal;
  host?: typeof workers;
}

let opened = 0;
/** Opens a text and gives what produces its outputs, each with what `given` or the call says. */
function program(text: string, given: Given = {}) {
  const { host = workers } = given;
  const uri = host.open(text, { uri: `playground:///check/p${++opened}.s` });
  return async (output: string, now: Given = {}): Promise<Produced> => {
    const { stdin, argv, firstLine = 0, signal } = { ...given, ...now };
    const { status, items } = await host.produce(
      {
        output,
        textDocument: { uri, text, firstLine },
        trigger: output === "listing" ? "change" : "run",
        ...(output === "run"
          ? { ...(stdin === undefined ? {} : { stdin }), ...(argv ? { argv } : {}) }
          : {}),
      },
      { timeoutMs: 120_000, ...(signal && output === "run" ? { signal } : {}) },
    );
    const of = <T>(kind: string) =>
      items.filter((i: Item) => i.kind === kind).map((i: Item) => i.data as T);
    const stream = (name: string) =>
      of<{ stream: string; text: string }>("text/x-ansi")
        .filter((d) => d.stream === name)
        .map((d) => d.text)
        .join("");
    return {
      status,
      stdout: stream("stdout"),
      stderr: stream("stderr"),
      problems: of<Produced["problems"]>("application/vnd.playground.diagnostics+json").flat(),
      tables: of<{ rows: unknown[][] }>("application/vnd.playground.table+json").map((t) =>
        t.rows.map((row) => row.join(" ")),
      ),
      steps: of<TraceData>(TRACE_KIND).flatMap((t) => t.steps.map(stepText)),
      marks: of<TraceData>(TRACE_KIND).flatMap((t) => t.steps.map(stepMarks)),
      more: of<TraceData>(TRACE_KIND).some((t) => t.more === true),
      text: [
        ...of<string>("text/plain"),
        ...of<{ text: string }>("application/vnd.playground.code+json").map((c) => c.text),
      ].join("\n"),
    };
  };
}

/** The simulator itself, for what the workers do not tell or would take long to. */
const script = `${readFileSync(join(dir, "simulator.js"), "utf8")}\nsimulator`;
const fresh = modules(() => runInThisContext(script) as Define);
/** A page that gives a program no input and shows nothing. */
const silent = { read: async () => null, write: () => {}, signal: new AbortController().signal };
const one = fresh();

let failed = 0;
function expect(name: string, condition: boolean, detail: () => unknown) {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${JSON.stringify(detail(), null, 1).slice(0, 4000)}`);
  }
}
const same = (name: string, got: unknown, wanted: unknown) =>
  expect(name, JSON.stringify(got) === JSON.stringify(wanted), () => ({ got, wanted }));

// The steps.
{
  const small = await program(
    either(
      `        .data
there:  .word 5
wide:   .double 1.5
        .text
        lw t1, there
        beq t1, t1, on
        nop
on:     jal keep
        fld ft0, wide, t0
        la t0, wide
        fsd ft0, 0(t0)
        li a7, 1
        li a0, -3
        ecall
        ebreak
.LFE0:
keep:   addi sp, sp, -4
        sw ra, 0(sp)
        lw ra, 0(sp)
        addi sp, sp, 4
        ret
`,
      `        .data
there:  .word 5
wide:   .double 1.5
        .text
        lw $t1, there
        beq $t1, $t1, on
        nop
on:     jal keep
        l.d $f0, wide
        s.d $f0, wide
        li $v0, 1
        li $a0, -3
        syscall
        mult $a0, $a0
        c.eq.d $f0, $f0
        li $v0, 10
        syscall
$LFE0:
keep:   addi $sp, $sp, -4
        sw $ra, 0($sp)
        lw $ra, 0($sp)
        addi $sp, $sp, 4
        jr $ra
`,
    ),
  )("steps");
  same(
    "a step has its statement, what changed, what it printed, where it goes, and the end",
    small.steps,
    either(
      [
        "lw t1, there: auipc x6,0xfc10 | t1 (x6): 0x10010000 (there), was 0",
        "lw t1, there: lw x6,0(x6) | t1 (x6): 5, was 0x10010000",
        "beq t1, t1, on | Goes on at line 8.",
        "jal keep | ra (x1): 0x400014 (on+4), was 0 | Goes on at line 17.",
        "addi sp, sp, -4 | sp (x2): 0x7fffeff8, was 0x7fffeffc | 0x7fffeff8: 0, new",
        "sw ra, 0(sp) | 0x7fffeff8: 0x400014 (return to on+4), new",
        "lw ra, 0(sp)",
        "addi sp, sp, 4 | sp (x2): 0x7fffeffc, was 0x7fffeff8",
        "ret | Goes on at line 9.",
        "fld ft0, wide, t0: auipc x5,0xfc10 | t0 (x5): 268501012 (0x10010014), was 0",
        "fld ft0, wide, t0: fld f0,-12(x5) | ft0 (f0): 1.5, was 0.0",
        "la t0, wide: auipc x5,0xfc10 | t0 (x5): 268501020 (0x1001001c), was 268501012",
        "la t0, wide: addi x5,x5,-20 | t0 (x5): 0x10010008 (wide), was 268501020",
        "fsd ft0, 0(t0) | 0x10010008 wide: 1.5, was 1.5",
        "li a7, 1 | a7 (x17): 1, was 0",
        "li a0, -3 | a0 (x10): -3 (0xfffffffd), was 0",
        'ecall | Prints "-3".',
        "ebreak | Stopped by `ebreak` on line 15.\n",
      ],
      [
        "lw $t1, there: lui $1,0x1001 | $at ($1): 0x10010000 (there), was 0",
        "lw $t1, there: lw $9,0($1) | $t1 ($9): 5, was 0",
        "beq $t1, $t1, on | Goes on at line 8.",
        "jal keep | $ra ($31): 0x400014 (on+4), was 0 | Goes on at line 19.",
        "addi $sp, $sp, -4 | $sp ($29): 0x7fffeff8, was 0x7fffeffc | 0x7fffeff8: 0, new",
        "sw $ra, 0($sp) | 0x7fffeff8: 0x400014 (return to on+4), new",
        "lw $ra, 0($sp)",
        "addi $sp, $sp, 4 | $sp ($29): 0x7fffeffc, was 0x7fffeff8",
        "jr $ra | Goes on at line 9.",
        "l.d $f0, wide: lui $1,0x1001",
        "l.d $f0, wide: ldc1 $f0,8($1) | $f0: 1.5, was 0.0",
        "s.d $f0, wide: lui $1,0x1001",
        "s.d $f0, wide: sdc1 $f0,8($1) | 0x10010008 wide: 1.5, was 1.5",
        "li $v0, 1 | $v0 ($2): 1, was 0",
        "li $a0, -3 | $a0 ($4): -3 (0xfffffffd), was 0",
        'syscall | Prints "-3".',
        "mult $a0, $a0 | lo: 9, was 0",
        "c.eq.d $f0, $f0 | flag 0: 1, was 0",
        "li $v0, 10 | $v0 ($2): 10, was 1",
        "syscall | The program ends.",
      ],
    ),
  );
  same(
    "a step says what points where, and whose places the stack has",
    [...(small.marks[5] ?? []), ...(small.marks[12] ?? [])],
    either(
      [
        "sp (x2) -> 0x7fffeff8",
        "0x7fffeff8 is keep's",
        // The stack is empty here.
        "sp (x2) -> 0x7fffeffc",
        "t0 (x5) -> 0x10010008 wide",
      ],
      ["$sp ($29) -> 0x7fffeff8", "0x7fffeff8 is keep's", "$sp ($29) -> 0x7fffeffc"],
    ),
  );
  const endless = await program(`loop: ${either("addi t0, t0, 1", "addiu $t0, $t0, 1")}\nj loop\n`)(
    "steps",
  );
  same(
    "a program without an end has a thousand steps, and more",
    [endless.steps.length, endless.more, endless.status],
    [1000, true, "ok"],
  );
  const read = program(local(`li a7, 5\necall\n${EXIT}`), { stdin: "42\n" });
  await read("run");
  const steps = (await read("steps")).steps;
  expect("the steps read what the run was given", /: 42, was /.test(steps[1] ?? ""), () => steps);
}

// The outputs of one run.
{
  const of = program(
    either(
      `        .data
word:   .word 1, 2
half:   .half 3
text:   .space 6
one:    .float 0
two:    .double 0
        .text
        la t0, word
        li t1, -7
        sw t1, 4(t0)
        sh t1, 8(t0)
        sb t1, 11(t0)
        li x7, 'h'
        sb t2, 13(t0)
        li t2, 0x3fc00000
        fmv.s.x ft0, t2
        fsw ft0, one, t3
        fcvt.d.s ft1, ft0
        fsd ft1, two, t3
        sw t1, -4(sp)
        li a0, 8
        li a7, 9
        ecall
        sw t1, (a0)
        li a7, 10
        ecall
`,
      `        .data
word:   .word 1, 2
half:   .half 3
text:   .space 6
one:    .float 0
two:    .double 0
        .text
        la $t0, word
        li $t1, -7
        sw $t1, 4($t0)
        sh $t1, half
        sb $t1, text+1
        li $10, 'h'
        sb $t2, text+3
        li $t2, 0x3fc00000
        mtc1 $t2, $f0
        s.s $f0, one
        cvt.d.s $f2, $f0
        s.d $f2, two
        sw $t1, -4($sp)
        li $a0, 8
        li $v0, 9
        syscall
        sw $t1, ($v0)
        li $v0, 10
        syscall
`,
    ),
  );
  const run = await of("run");
  same(
    "a run that prints nothing",
    [run.status, run.stdout, run.stderr, run.problems],
    ["ok", "", "", []],
  );
  const registers = await of("registers");
  same(
    "the registers it names or changed, and the counters",
    registers.tables,
    either(
      [
        [
          "sp (x2) 0x7fffeffc 2147479548",
          "t0 (x5) 0x10010000 268500992",
          "t1 (x6) 0xfffffff9 -7",
          "t2 (x7) 0x3fc00000 1069547520",
          "a0 (x10) 0x10040000 268697600",
          "a7 (x17) 0x0000000a 10",
          "t3 (x28) 0x10010038 268501048",
        ],
        ["ft0 (f0) 0xffffffff3fc00000 1.5 single", "ft1 (f1) 0x3ff8000000000000 1.5 double"],
        ["0x0040005c 23"],
      ],
      [
        [
          "$at ($1) 0x10010000 268500992",
          "$v0 ($2) 0x0000000a 10",
          "$a0 ($4) 0x00000008 8",
          "$t0 ($8) 0x10010000 268500992",
          "$t1 ($9) 0xfffffff9 -7",
          "$t2 ($10) 0x3fc00000 1069547520",
          "$sp ($29) 0x7fffeffc 2147479548",
        ],
        ["$f0 0x3fc00000 1.5 5.28426686e-315", "$f2 0x00000000 0 1.5", "$f3 0x3ff80000 1.9375 "],
        ["0x00000000 0x00000000 0x00400068 26"],
      ],
    ),
  );
  const memory = await of("memory");
  same("the memory it wrote, each place with its size and its label", memory.tables, [
    [
      "0x10010004 word+4 0xfffffff9 -7",
      "0x10010008 half 0xfff9 -7",
      "0x1001000b text+1 0xf9 -7",
      "0x1001000d text+3 0x68 104",
      "0x10010010 one 0x3fc00000 1.5",
      "0x10010018 two 0x3ff8000000000000 1.5",
      "0x10040000 heap 0xfffffff9 -7",
      "0x7fffeff8 stack 0xfffffff9 -7",
    ],
  ]);
  same("asked again, the registers are a new run's", await of("registers"), registers);
  same("and so is the memory", await of("memory"), memory);
}
{
  const many = await program(
    local(`.data\na: .space 1200\n.text\nla t0, a\nli t1, 300\nloop: sw t1, (t0)
addi t0, t0, 4\naddi t1, t1, -1\nbgtz t1, loop\n${EXIT}`),
  )("memory");
  same(
    "the memory of a program that wrote 300 places",
    [many.tables[0]?.length, many.tables[0]?.at(-1), many.text],
    [256, "0x100103fc a+1020 0x0000002d 45", "and 44 more places"],
  );
  // `word` stores "ABCD". A larger store stays; one that a later store covers in part is split.
  const stores = async (...lines: string[]) => {
    const { tables, text } = await program(
      local(
        `.data\n.align 3\nb: .space 2048\n.text\nla a0, b\nli t0, 0x44434241\n${lines.join("\n")}\n${EXIT}`,
      ),
    )("memory");
    return tables[0] ?? text;
  };
  const changed = "0x10010004 b+4 0x44434141 1145258305";
  same(
    "the memory of a program whose stores overlap",
    [
      await stores("sw t0, 4(a0)", "sb t0, 5(a0)"),
      await stores("sw t0, 4(a0)", "sb t0, 5(a0)", "sw t0, 8(a0)"),
      await stores("sb t0, 5(a0)", "sw t0, 4(a0)", "li t0, 0", "sb t0, 4(a0)"),
      await stores("sh t0, 4(a0)", "sb t0, 7(a0)", "sw t0, 4(a0)"),
    ],
    [
      [changed],
      [changed, "0x10010008 b+8 0x44434241 1145258561"],
      ["0x10010004 b+4 0x44434200 1145258496"],
      ["0x10010004 b+4 0x44434241 1145258561"],
    ],
  );
  if (riscv) {
    // RARS takes an address of 8 bytes that is one of 4: also over the end of a page of marks.
    same(
      "and whose stores of 8 bytes do",
      [
        await stores("fsd ft0, 4(a0)", "sw t0, 8(a0)", "fsd ft0, 8(a0)"),
        await stores("fsd ft0, 8(a0)", "fsd ft0, 4(a0)"),
        await stores("sw t0, 1024(a0)", "fsd ft0, 1020(a0)"),
      ],
      [
        ['0x10010004 b+4 00 00 00 00 "\\0\\0\\0\\0"', "0x10010008 b+8 0x0000000000000000 0"],
        ["0x10010004 b+4 0x0000000000000000 0", '0x1001000c b+12 00 00 00 00 "\\0\\0\\0\\0"'],
        ["0x100103fc b+1020 0x0000000000000000 0"],
      ],
    );
    const wide = await program(
      `.attribute arch, "rv64gc"\nli t0, 0x123456789abcdef0\nli t1, -2\n${EXIT}`,
    )("registers");
    same("the registers of a program for 64 bits", wide.tables[0], [
      "t0 (x5) 0x123456789abcdef0 1311768467463790320",
      "t1 (x6) 0xfffffffffffffffe -2",
      "a7 (x17) 0x000000000000000a 10",
    ]);
  } else {
    const kernel = await program(
      `li $t0, 7\nsw $t0, saved\n${local(EXIT)}.kdata\nsaved: .word 0\n`,
    )("memory");
    same("what it wrote to `.kdata`", kernel.tables, [["0x90000000 saved 0x00000007 7"]]);
  }
}
{
  const text = either(
    'loop:   li t0, 0x12345\n        j loop\n        beqz t0, loop\n        .data\nd:      .word 1, 2\n        .asciz "ab"\n        .align 2\ne:      .space 20\n',
    'loop:   li $t0, 0x12345\n        j loop\n        beqz $t0, loop\n        .data\nd:      .word 1, 2\n        .asciiz "ab"\n        .align 2\ne:      .space 20\n',
  );
  same(
    "the machine code beside its lines, data as its bytes",
    (await program(text)("listing")).text.split("\n"),
    [
      ".text",
      "loop:",
      ...either(
        [
          "00400000  000122b7  lui x5,18             li t0, 0x12345",
          "00400004  34528293  addi x5,x5,837",
          "00400008  ff9ff06f  jal x0,0x00400000     j loop",
          "0040000c  fe028ae3  beq x5,x0,0x00400000  beqz t0, loop",
        ],
        [
          "00400000  3c010001  lui $1,0x1            li $t0, 0x12345",
          "00400004  34282345  ori $8,$1,9029",
          "00400008  08100000  j 0x00400000          j loop",
          "0040000c  1100fffc  beq $8,$0,0x00400000  beqz $t0, loop",
        ],
      ),
      ".data",
      "d:",
      "10010000  00000001 00000002",
      "10010008  61 62 00                 ab.",
      "e:",
      "1001000c  20 bytes of 0",
    ],
  );
  const wrong = await program("nop\nadd t0\n")("listing");
  same(
    "no machine code of a program with errors",
    [wrong.status, wrong.stderr],
    [
      "error",
      `line 2: \`add\` has other operands: \`${either("add t1,t2,t3", "add $t1,$t2,$t3")}\`\n`,
    ],
  );
}

// What the program reads.
{
  const echo = local(`.data
line: .space 8
.text
loop: li a0, 0
la a1, line
li a2, 8
li a7, 63
ecall
take
beqz a0, end
mv a2, a0
li a0, 1
la a1, line
li a7, 64
ecall
j loop
end: li a7, 10
ecall
`);
  const read = async (given: Given) => (await program(echo, given)("run")).stdout;
  same(
    "the input's lines as their bytes, then the end",
    await read({ stdin: "né\n\n\u{1F600} more than eight\nx" }),
    "né\n\n\u{1F600} more than eight\nx\n",
  );
  // The field's text is the whole input, also where the page could ask; an empty field asks.
  same(
    "text in the input field is read, and no more asked",
    await read({ stdin: "field", host: asking }),
    "field\n",
  );
  same(
    "an empty input field asks the reader",
    await read({ stdin: "", host: asking }),
    "typed\nlater\n",
  );
  same("no input is an end", await read({}), "");

  const lines = local(`li a7, 5
ecall
take
li a7, 1
ecall
li a7, 12
ecall
take
li a7, 11
ecall
.data
rest: .space 6
.text
la a0, rest
li a1, 6
li a7, 8
ecall
li a7, 4
ecall
li a0, 0
li a7, 5
ecall
li a7, 10
ecall
`);
  const mixed = await program(lines, { stdin: " 42 \nabcdefgh\nx1\n" })("run");
  same(
    "a number, a character, the rest of its line as far as it fits, then no number",
    [mixed.stdout, mixed.stderr],
    [
      "42abcdef",
      "line 22: The program reads a whole number from -2147483648 to 2147483647, alone on its line, and this line is `x1`\n",
    ],
  );
  const of = program(lines, { stdin: "1\n2\n" });
  const short = await of("run");
  const again = [await of("registers"), await of("registers")];
  same(
    "reading on after the end is an error at its line",
    [short.status, short.stderr, short.problems.map((p) => p.range.start.line)],
    ["error", "line 17: The input has ended, and the program reads on\n", [16]],
  );
  same(
    "a new run for the registers reads the same lines",
    [again[1]?.tables, again[1]?.stderr],
    [again[0]?.tables, short.stderr],
  );

  const named = local(`mv s0, a0
mv s1, a1
loop: beqz s0, end
lw a0, 0(s1)
li a7, 4
ecall
li a0, '|'
li a7, 11
ecall
addi s1, s1, 4
addi s0, s0, -1
j loop
end: li a7, 10
ecall
`);
  same(
    "the program's arguments",
    (await program(named, { argv: ["one", "two words", "", "é"] })("run")).stdout,
    "one|two words||é|",
  );
}

// Every system call that the help names.
{
  const data = `.data
s: .asciz "text"
f: .float 0.1
d: .double 0.1
b: .space 8
.text
`;
  const float = either("flw fa0, f, t0", "l.s $f12, f");
  const double = either("fld fa0, d, t0", "l.d $f12, d");
  const print = (call: number) => `li a7, ${call}\necall\n`;
  const say = print(1);
  const now = Math.floor(Date.now() / 2 ** 32);
  const works: [calls: number[], text: string, stdin: string, stdout: string | RegExp][] = [
    [[1], `li a0, -5\n${say}`, "", "-5"],
    [[2], `${float}\n${print(2)}`, "", "0.1"],
    [[3], `${double}\n${print(3)}`, "", "0.1"],
    [[4], `la a0, s\n${print(4)}`, "", "text"],
    [[5], `${print(5)}take\n${say}`, "-12\n", "-12"],
    [[6], `${print(6)}takef\n${print(2)}`, "2.5\n", "2.5"],
    [[7], `${print(7)}takef\n${print(3)}`, " 1e-3 \n", "0.001"],
    [[8], `la a0, b\nli a1, 8\n${print(8)}${print(4)}`, "né\n", "né\n"],
    [
      [9, 34],
      `li a0, 5\n${print(9)}take\n${print(34)}li a0, 4\n${print(9)}take\n${print(34)}`,
      "",
      "0x100400000x10040008",
    ],
    [[10], `${EXIT}${say}`, "", ""],
    [[11], `li a0, 'x'\n${print(11)}li a0, 233\n${print(11)}`, "", "xé"],
    [[12], `${print(12)}take\n${say}${print(12)}take\n${say}`, "A\n", "6510"],
    [[30], `${print(30)}mv a0, a1\n${say}`, "", String(now)],
    [[32], `li a0, 50\n${print(32)}${say}`, "", "50"],
    [[12, 1], `${print(12)}take\n${say}`, "\u{1F600}\n", "128512"],
    [[34], `li a0, -2\n${print(34)}`, "", "0xfffffffe"],
    [[35], `li a0, 5\n${print(35)}`, "", `${"0".repeat(29)}101`],
    [[36], `li a0, -1\n${print(36)}`, "", "4294967295"],
    // The numbers of java.util.Random, as RARS and MARS promise them.
    [[40, 41], `li a0, 7\nli a1, 42\n${print(40)}li a0, 7\n${print(41)}${say}`, "", "-1170105035"],
    [[42], `li a0, 7\nli a1, 42\n${print(40)}li a0, 7\nli a1, 10\n${print(42)}${say}`, "", "0"],
    [
      [43],
      `li a0, 7\nli a1, 42\n${print(40)}li a0, 7\n${print(43)}takef\n${print(2)}`,
      "",
      "0.7275637",
    ],
    [
      [44],
      `li a0, 7\nli a1, 42\n${print(40)}li a0, 7\n${print(44)}takef\n${print(3)}`,
      "",
      "0.7275636800328681",
    ],
    [
      [63, 64],
      `li a0, 0\nla a1, b\nli a2, 3\n${print(63)}take\nmv a2, a0\nli a0, 1\n${print(64)}`,
      "abcd\n",
      "abc",
    ],
    // A length that cannot be is the calls' own error, -1, and not one of the simulator's.
    [
      [63, 64],
      `li a0, 0\nla a1, b\nli a2, -1\n${print(63)}take\n${say}li a0, 1\nli a2, -1\n${print(64)}take\n${say}`,
      "abcd\n",
      "-1-1",
    ],
    [[63], `li a0, 0\nla a1, b\nli a2, 0x7fffffff\n${print(63)}take\n${say}`, "abcd\n", "5"],
    // A character in two writes.
    [
      [64],
      `li t0, 0xa9c3\nla t1, b\nsh t0, (t1)\nli a0, 1\nmv a1, t1\nli a2, 1\n${print(64)}li a0, 1\naddi a1, t1, 1\n${print(64)}`,
      "",
      "é",
    ],
    [[93], `li a0, 0\n${print(93)}${say}`, "", ""],
  ];
  for (const [calls, text, stdin, stdout] of works) {
    const p = await program(local(`${data}${text}${EXIT}`), { stdin })("run");
    same(`system call ${calls.join(" and ")}`, [p.status, p.stdout, p.stderr], ["ok", stdout, ""]);
  }
  const tried = new Set(
    works.flatMap(([calls]) => calls.map((n) => (riscv ? String(n) : (NUMBERS[n] ?? String(n))))),
  );
  same(
    "that is all that the help names",
    Object.keys(dialect.calls).filter((n) => !tried.has(n)),
    [],
  );
  const errors = await program(
    local(`${data}li a0, 2\nla a1, s\nli a2, 4\n${print(64)}li a0, 3\n${print(93)}`),
  )("run");
  same(
    "what it writes to 2, and the code it ends with",
    [errors.status, errors.stdout, errors.stderr],
    ["error", "", "textThe program ended with exit status 3.\n"],
  );
}
if (riscv) {
  // In a program for 64 bits they print them all.
  const values = [0n, -1n, 4294967296n, 2432902008176640000n, -(2n ** 63n)];
  const text = values
    .flatMap((value) =>
      [1, 34, 35, 36].map(
        (call) => `li a0, ${value}\nli a7, ${call}\necall\nli a0, 10\nli a7, 11\necall\n`,
      ),
    )
    .join("");
  const p = await program(`.attribute arch, "rv64gc"\n${text}${EXIT}`)("run");
  same(
    "64 bits printed by the calls 1, 34, 35 and 36",
    p.stdout.trimEnd().split("\n"),
    values.flatMap((value) => {
      const bits = BigInt.asUintN(64, value);
      return [
        String(value),
        `0x${bits.toString(16).padStart(16, "0")}`,
        bits.toString(2).padStart(64, "0"),
        String(bits),
      ];
    }),
  );
}
{
  // The others: an error at its line, but for a few that do what they say: GetCWD gives `/`,
  // RuntimeSbrk is as Sbrk, and CpuTicks counts.
  const quiet: number[] = [];
  const said = new Set<string>();
  const text = (n: number) =>
    local(
      `.data\nb: .space 8\n.text\nla a0, b\nli a1, ${n === 13 || n === 1024 ? 0 : 0x10010000}\nli a2, 1\nCALL\necall\n${EXIT}`,
    ).replace("CALL", () => `li ${either("a7", "$v0")}, ${n}`);
  const others = Array.from({ length: 1200 }, (_, n) => n).filter(
    (n) => (n < 130 || n > 1000) && !(n in dialect.calls),
  );
  for (const n of others) {
    const ran = await runProgram(one, dialect, text(n), [], {
      read: async () => null,
      write: () => {},
      signal: new AbortController().signal,
    });
    if (Array.isArray(ran)) throw new Error(`system call ${n} is not assembled`);
    const { status, items } = report(ran, dialect, text(n), 0);
    const [told] = items.map((item) => (item.data as { text: string }).text);
    if (status === "ok") quiet.push(n);
    else said.add((told ?? "").replace(/system call \d+/, "system call N").trim());
  }
  same("the calls that work without a word in the help", quiet, either([17, 1100], [1100, 1101]));
  same(
    "what is said of the others",
    [...said].sort(),
    [
      "There are no dialogs here: the calls 1 to 12 print, and read a line of the input",
      "There are no files here: a program reads from 0, the input, and writes to 1 and 2, the output",
      "There is no sound here",
      "There is no system call N",
    ].map((message) => `line 8: ${message}`),
  );
}

// Each way to end: the status, what is said, and where.
for (const [name, text, status, said, line] of [
  ["the exit call", EXIT, "ok", "", undefined],
  [
    "past the last instruction",
    "nop\n",
    "ok",
    "The program ran past its last instruction: ",
    undefined,
  ],
  ["no instruction", ".data\n.word 1\n", "ok", "There is no instruction to start at.", undefined],
  [
    "a return with no caller",
    "nop\nret\n",
    "error",
    `line 2: \`${either("ret", "jr $ra")}\` goes to the address in \`${either("ra", "$ra")}\`, which is 0: end`,
    1,
  ],
  [
    "a jump to nowhere",
    "li t0, 0x400100\njr t0\n",
    "error",
    "line 2: This goes to 0x00400100, where no instruction is",
    1,
  ],
  [
    "a load from nowhere",
    "li t0, 0\nlw t1, 8(t0)\n",
    "error",
    "line 2: Nothing is at the address 0x00000008",
    1,
  ],
  [
    "a store amid a word",
    "la t0, a\nsw t1, 2(t0)\n.data\na: .word 1, 2\n",
    "error",
    "line 2: The address 0x10010002 is no multiple of 4",
    1,
  ],
  [
    "a load of half a word amid one",
    "la t0, a\nlh t1, 1(t0)\n.data\na: .word 1, 2\n",
    "error",
    "line 2: The address 0x10010001 is no multiple of 2, the bytes that `lh` moves",
    1,
  ],
  ["a jump to 0", "li t0, 0\njr t0\n", "error", "line 2: This goes to 0x00000000, where", 1],
  [
    "more to print than there is memory",
    ".data\na: .word 0\n.text\nli a0, 1\nla a1, a\nli a2, 0x3fffffff\nli a7, 64\necall\n",
    "error",
    "line 8: Nothing is at the address 0x5000fffe",
    7,
  ],
  [
    "a bound of 0",
    "li a0, 1\nli a1, 0\nli a7, 42\necall\n",
    "error",
    `line 4: The upper bound in \`${either("a1", "$a1")}\` has to be 1 or more`,
    3,
  ],
  [
    "a store into the program",
    "a: nop\nla t0, a\nsw t0, (t0)\n",
    "error",
    "line 3: A program here can neither read nor change its own instructions",
    2,
  ],
  [
    "a load of the program",
    "a: nop\nla t0, a\nlw t0, (t0)\n",
    "error",
    "line 3: A program here can neither read nor change its own instructions",
    2,
  ],
  [
    "the keyboard",
    "li t0, 0xffff0000\nlw t1, (t0)\n",
    "error",
    "line 2: 0xffff0000 is where RARS and MARS have a keyboard",
    1,
  ],
  [
    "a number that is none",
    "li a7, 5\necall\n",
    "error",
    "line 2: The program reads a whole number from -2147483648 to 2147483647, alone on its line, and this line is `one`",
    1,
  ],
  [
    "too much memory",
    "li a0, 0x7fffffff\nli a7, 9\necall\n",
    "error",
    "line 3: There is not so much memory left",
    2,
  ],
  ["an error of the text", "nop\nmovx t0, t1\n", "error", "line 2: `movx` is no instruction", 1],
  ...either(
    [
      ["ebreak", "nop\nebreak\n", "ok", "Stopped by `ebreak` on line 2.", undefined],
      ...["ld t0", "sd t0", "fld ft0", "fsd ft0"].map((move) => [
        `${move} amid a word`,
        `.attribute arch, "rv64gc"\nla t1, a\n${move}, 2(t1)\n.data\na: .dword 1, 2\n`,
        "error",
        "line 3: The address 0x10010002 is no multiple of 4",
        2,
      ]),
      [
        "a return from no exception",
        "nop\nuret\n",
        "error",
        "line 2: `uret` goes back to where an exception interrupted the program: 0x00000000",
        1,
      ],
      ["wfi", "nop\nwfi\n", "error", "line 2: No interrupt comes here", 1],
      [
        "a CSR that is not here",
        "csrr t0, 0x300\n",
        "error",
        "line 1: Attempt to access unavailable CSR",
        0,
      ],
    ],
    [
      ["break", "nop\nbreak\n", "error", "line 2: `break` ended the program", 1],
      [
        "a return from no exception",
        "nop\neret\n",
        "error",
        "line 2: `eret` goes back to where an exception interrupted the program: 0x",
        1,
      ],
      [
        "a trap",
        "li $t0, 1\nteq $t0, $t0\n",
        "error",
        "line 2: The condition of this trap holds",
        1,
      ],
      [
        "a sum that does not fit",
        "li $t0, 0x7fffffff\naddi $t0, $t0, 1\n",
        "error",
        "line 2: The result does not fit in 32 bits",
        1,
      ],
      [
        "a product that does not fit",
        "li $t0, 0x7fffffff\nmulo $t0, $t0, $t0\n",
        "error",
        "line 2: The product does not fit in 32 bits",
        1,
      ],
      [
        "a division by 0",
        "li $t0, 1\ndiv $t0, $t0, $zero\n",
        "error",
        "line 2: This divides by 0",
        1,
      ],
      [
        "an odd register of a double",
        "nop\nadd.d $f1, $f2, $f4\n",
        "error",
        "line 2: A number of 64 bits is in two registers",
        1,
      ],
      [
        "another rounding",
        "li $t0, 1\nctc1 $t0, $f31\n",
        "error",
        "line 2: MARS always rounds to nearest",
        1,
      ],
    ],
  ),
] as [string, string, string, string, number | undefined][]) {
  const of = program(local(text), { stdin: "one\n" });
  const p = await of("run");
  const registers = await of("registers");
  expect(
    name,
    p.status === status &&
      (said ? p.stderr.startsWith(said) : p.stderr === "") &&
      p.problems[0]?.range.start.line === line &&
      registers.status === status &&
      (name === "an error of the text"
        ? registers.stderr === p.stderr
        : registers.tables.length > 0),
    () => ({ p, registers }),
  );
}
if (!riscv) {
  const handled = await program(`        li $t0, 0
        lw $t1, 0($t0)
        li $v0, 1
        syscall
        li $v0, 10
        syscall
        .ktext 0x80000180
        mfc0 $k0, $14
        addiu $k0, $k0, 4
        mtc0 $k0, $14
        mfc0 $a0, $13
        srl $a0, $a0, 2
        eret
`)("run");
  same(
    "a program of its own for faults",
    [handled.status, handled.stdout, handled.stderr],
    ["ok", "4", ""],
  );
}

// The instructions that end a program, by when they do, for every two of some edge values. QEMU
// ends there too, so reference.ts cannot have them. Those that divide do it by 0.
if (!riscv) {
  const values = [0, 1, -1, 2, -2, 99, -100, 0x7fff, -0x8000, 65536, 0x7fffffff, -0x80000000];
  const small = (b: number) => b >= -0x8000 && b <= 0x7fff;
  const misfit = (sum: number) => sum !== (sum | 0);
  const u = (n: number) => n >>> 0;
  const faults: Record<string, (a: number, b: number) => boolean> = {
    "teq $t1, $t2": (a, b) => a === b,
    "tne $t1, $t2": (a, b) => a !== b,
    "tge $t1, $t2": (a, b) => a >= b,
    "tgeu $t1, $t2": (a, b) => u(a) >= u(b),
    "tlt $t1, $t2": (a, b) => a < b,
    "tltu $t1, $t2": (a, b) => u(a) < u(b),
    "teqi $t1, B": (a, b) => a === b,
    "tnei $t1, B": (a, b) => a !== b,
    "tgei $t1, B": (a, b) => a >= b,
    "tgeiu $t1, B": (a, b) => u(a) >= u(b),
    "tlti $t1, B": (a, b) => a < b,
    "tltiu $t1, B": (a, b) => u(a) < u(b),
    "add $t3, $t1, $t2": (a, b) => misfit(a + b),
    "addi $t3, $t1, B": (a, b) => misfit(a + b),
    "sub $t3, $t1, $t2": (a, b) => misfit(a - b),
    "subi $t3, $t1, B": (a, b) => misfit(a - b),
    "neg $t3, $t1": (a) => misfit(-a),
    "mulo $t3, $t1, $t2": (a, b) => misfit(a * b),
    "mulou $t3, $t1, $t2": (a, b) => u(a) * u(b) > 0xffffffff,
    "div $t3, $t1, $t2": (_, b) => b === 0,
    "divu $t3, $t1, $t2": (_, b) => b === 0,
    "rem $t3, $t1, $t2": (_, b) => b === 0,
    "remu $t3, $t1, $t2": (_, b) => b === 0,
  };
  const cases = Object.entries(faults).flatMap(([form, when]) =>
    values.flatMap((a) =>
      values
        .filter((b) => !form.endsWith("B") || small(b))
        .map((b) => ({ name: `${form} of ${a}, ${b}`, form, a, b, ends: when(a, b) })),
    ),
  );
  const text = `        .data
ends:   .space ${cases.length}
        .text
        la $s0, ends
${cases
  .map(
    ({ form, a, b }) =>
      `li $t1, ${a}\nli $t2, ${b}\nli $s1, 0\n${form.replace("B", `${b}`)}\nsb $s1, ($s0)\naddiu $s0, $s0, 1`,
  )
  .join("\n")}
        li $v0, 10
        syscall
        .ktext 0x80000180
        li $s1, 1
        mfc0 $k0, $14
        addiu $k0, $k0, 4
        mtc0 $k0, $14
        eret
`;
  const ran = await runProgram(one, dialect, text, [], {
    read: async () => null,
    write: () => {},
    signal: new AbortController().signal,
  });
  if (Array.isArray(ran)) throw new Error(ran[0]?.message);
  same("it ran to its end", ran.outcome, { by: "exit", code: 0 });
  const found = ran.program.readMemoryBytes(ran.program.getAddressOfLabel("ends"), cases.length);
  same(
    `when an instruction ends a program, ${cases.length} cases`,
    cases.filter(({ ends }, i) => (found[i] === 1) !== ends).map(({ name }) => name),
    [],
  );
} else {
  const { tables } = await program(`nop
rdcycle t0
rdinstret t1
rdcycleh t2
rdinstreth t3
fence 1, 1
fence.i
rdcycle t4
${EXIT}`)("registers");
  same(
    "the counters: t2 and t3, their upper halves, stay 0",
    tables[0]?.filter((row) => row.startsWith("t")),
    [
      "t0 (x5) 0x00000001 1",
      "t1 (x6) 0x00000002 2",
      "t2 (x7) 0x00000000 0",
      "t3 (x28) 0x00000000 0",
      "t4 (x29) 0x00000007 7",
    ],
  );
}

// Where a program starts.
{
  const say = (letter: string) => `li a0, '${letter}'\nli a7, 11\necall\n${EXIT}`;
  for (const [name, text, stdout] of [
    ["at the first instruction", `${say("a")}main: ${say("m")}`, "a"],
    ["at a global main", `.globl main\n${say("a")}main: ${say("m")}`, "m"],
    [
      "at a global _start",
      `.globl _start, main\n${say("a")}main: ${say("m")}_start: ${say("s")}`,
      "s",
    ],
    ["at a global main that the code above names", `.globl main\nj main\nmain: ${say("m")}`, "m"],
  ] as const) {
    const p = await program(local(text))("run");
    same(`it starts ${name}`, [p.status, p.stdout], ["ok", stdout]);
  }
  for (const [name, text, said] of [
    [
      "in the function above main",
      `f: ret\nmain: call f\n${EXIT}`,
      /`\. Without `\.globl main` a program starts at its first instruction$/,
    ],
    [
      "at main and not at the call of it",
      `.globl main\ncall main\n${EXIT}main: ret\n`,
      /`\. This one started at `main`, which is global, and not at its first instruction$/,
    ],
    ["at main, where that is no wonder", ".globl main\nmain: ret\n", /and `(ecall|syscall)`$/],
  ] as const) {
    const p = await program(local(text))("run");
    expect(`what is said of a start ${name}`, said.test(p.stderr.trim()), () => p);
  }
}

// Several documents run at once, each in a simulator of its own, and the worker hears the host. A loop
// without an end stops by the package's own limit, and the registers stay.
{
  const of = program(local("nop\nloop: addi t0, t0, 1\nj loop\n"));
  const endless = of("run");
  let ended = false;
  endless.then(() => {
    ended = true;
  });
  const counting = (value: number, input: string) =>
    program(
      local(`.data
value: .word ${value}
.text
li a7, 5
ecall
take
mv s0, a0
li t0, 300000
loop: addi t0, t0, -1
sw s0, value, t1
lw s0, value
bnez t0, loop
mv a0, s0
li a7, 1
ecall
${EXIT}`).replace(/^sw (.*), value.*$/m, (line, register) =>
        riscv ? line : `sw ${register}, value`,
      ),
      { stdin: input },
    );
  const stop = new AbortController();
  const stopped = program(local("loop: addi t0, t0, 1\nj loop\n"), { signal: stop.signal })(
    "run",
  ).then(
    () => "ended",
    () => "stopped",
  );
  const all = [counting(1, "11\n"), counting(2, "22\n"), counting(3, "three\n")];
  setTimeout(() => stop.abort(), 300);
  const ran = await Promise.all(all.map((of) => of("run")));
  const memory = await Promise.all(all.map((of) => of("memory")));
  same(
    "three programs run while others have no end, each with its own memory and input",
    [ended, await stopped, ran.map((p) => p.stdout), memory.map((p) => p.tables[0]?.[0] ?? p.text)],
    [
      false,
      "stopped",
      ["11", "22", ""],
      [
        "0x10010000 value 0x0000000b 11",
        "0x10010000 value 0x00000016 22",
        "The program wrote nothing to the memory.",
      ],
    ],
  );
  const p = await endless;
  const registers = await of("registers");
  expect(
    "one without an end is stopped after 20 seconds, and leaves its registers",
    p.status === "error" &&
      /^The program did not end: stopped after 20 seconds and [\d,]{7,} instructions, at line [23]\.\n$/.test(
        p.stderr,
      ) &&
      /^\$?t0 \(\S+\) 0x[0-9a-f]{8} \d{4,}$/.test(registers.tables[0]?.at(-1) ?? ""),
    () => ({ p, registers }),
  );
  same(
    "the worker runs the next program",
    (await program(local(`li a0, 7\nli a7, 1\necall\n${EXIT}`))("run")).stdout,
    "7",
  );
}

// Stop, at once: while a program computes, sleeps or waits for the reader. It prints nothing more.
for (const [name, text] of [
  ["computes", "loop: j loop\n"],
  ["sleeps", "li a0, 0x7fffffff\nli a7, 32\necall\nli a7, 1\necall\n"],
  ["waits for a number", "li a7, 5\necall\n"],
  ["waits for bytes", "la a1, b\nli a2, 4\nli a0, 0\nli a7, 63\necall\n.data\nb: .word 0\n"],
] as const) {
  const { program: assembled } = assemble(fresh(), dialect, local(text));
  const stop = new AbortController();
  let late = 0;
  setTimeout(() => stop.abort(), 100);
  if (!assembled) throw new Error(`${name}: not assembled`);
  assembled.setUndoEnabled(false);
  assembled.initialize(false);
  const end = await Promise.race([
    execute(assembled, {
      read: () =>
        new Promise((_, reject) => {
          stop.signal.addEventListener("abort", () => reject(stop.signal.reason));
        }),
      write: () => {
        if (stop.signal.aborted) late += 1;
      },
      signal: stop.signal,
    }),
    new Promise((resolve) => setTimeout(resolve, 60_000, "it runs on").unref()),
  ]);
  same(`Stop ends a program that ${name}`, [end, late], [{ by: "stopped" }, 0]);
}

// What a run leaves for the other outputs. Each run ends with another number in `s0`, and `s1` has
// the number of its arguments.
{
  const turns = (n: string) =>
    local(`mv s1, a0
li a0, 0
li a7, 41
ecall
mv s0, a0
li a7, 1
ecall
li a7, 11
li a0, 10
ecall
li a7, 5
ecall
take
mv t0, a0
loop: addi t0, t0, -1
bgtz t0, loop
${n}`);
  const row = (name: string, { tables }: Produced) =>
    Number(
      tables[0]
        ?.find((one) => one.startsWith(name) || one.startsWith(`$${name}`))
        ?.split(" ")
        .at(-1),
    );
  const text = turns(EXIT);
  const first = ({ stdout }: Produced) => Number(stdout.split("\n")[0]);

  // Two runs of one document at once: the one that began first ends last.
  const twice = program(text);
  const older = twice("run", { stdin: "3000000\n" });
  const newer = await twice("run", { stdin: "1\n" });
  const late = first(await older);
  const left = row("s0", await twice("registers"));
  expect(
    "a run that began earlier and ends later leaves nothing",
    left === first(newer) && left !== late,
    () => ({ left, newer, late }),
  );

  const again = program(text, { argv: ["one", "two"], stdin: "1\n" });
  const ran = first(await again("run"));
  const shown = [await again("registers"), await again("registers")];
  expect(
    "registers show the last run, and asked again a new one with its arguments",
    row("s0", shown[0] as Produced) === ran &&
      row("s0", shown[1] as Produced) !== ran &&
      shown.every((p) => row("s1", p) === 2),
    () => ({ ran, shown }),
  );
  const done = first(await again("run"));
  const begun = again("run", { stdin: "3000000\n" });
  const during = row("s0", await again("registers"));
  const own = first(await begun);
  expect("a run that begins forgets the last one", during !== done && during !== own, () => ({
    during,
    done,
    own,
  }));
  const kept = row("s0", await again("registers"));
  same("and leaves its registers, though they were asked for while it went on", kept, own);

  // Runs one after the other are in one simulator.
  const store = (n: number) => {
    const at = either(", x, t1", ", x");
    return program(local(`.data\nx: .word 0\n.text\nli s0, ${n}\nsw s0${at}\n${EXIT}`));
  };
  const [one, other] = [store(1), store(2)];
  await one("run");
  await other("run");
  const mine = [await one("registers"), await one("memory")];
  same(
    "a run leaves its registers and its memory, also when another program has run since",
    [row("s0", mine[0] as Produced), mine[1]?.tables],
    [1, [["0x10010000 x 0x00000001 1"]]],
  );

  // After a Stop `registers` alone is a new run, on what the stopped one was given: also the input
  // that it had not read yet.
  const stop = new AbortController();
  const slow = program(
    local(`mv s1, a0
li t0, 3000000
loop: addi t0, t0, -1
bnez t0, loop
li a7, 5
ecall
take
mv s0, a0
${EXIT}`),
    { argv: ["one"], stdin: "7\n" },
  );
  setTimeout(() => stop.abort(), 100);
  const early = await slow("run", { signal: stop.signal }).then(
    () => false,
    () => true,
  );
  const later = await slow("registers");
  expect(
    "a stopped run leaves what it was given, and no registers",
    early && row("s0", later) === 7 && row("s1", later) === 1 && later.stderr === "",
    () => ({ early, later }),
  );
}

// An output asked alone says how its program ended.
{
  const text = local("li t0, 0\nlw t1, (t0)\n");
  const said = "line 2: Nothing is at the address 0x00000000\n";
  const alone = await program(text)("registers");
  const of = program(text);
  await of("run");
  const after = await of("registers");
  same(
    "registers alone say what ended the program, and after `run` they leave that to it",
    [alone.status, alone.stderr, after.status, after.stderr],
    ["error", said, "error", ""],
  );
}

// What it prints is shown before it asks, and the time the reader takes is not the program's.
{
  const text = local(
    `.data\nq: .asciz "Name? "\n.text\nla a0, q\nli a7, 4\necall\nli a7, 12\necall\ntake\nli a7, 11\necall\n${EXIT}`,
  );
  const shown: string[] = [];
  const host = await startPackage(dir, {
    roles: ["outputs"],
    variant: 0,
    features: { input: ["x"] },
  });
  const uri = host.open(text);
  await host.produce(
    { output: "run", textDocument: { uri }, trigger: "run" },
    {
      onItems: (items) =>
        shown.push(items.map((item) => (item.data as { text: string }).text).join("")),
    },
  );
  await host.close();
  same("the question is shown before the answer is asked for", shown[0], "Name? ");

  // The limit is looked at between slices, so the program has to run on after the answer.
  const longer = local(
    `li a7, 12\necall\nli t0, 100000\non: addi t0, t0, -1\nbnez t0, on\n${EXIT}`,
  );
  const { program: assembled } = assemble(fresh(), dialect, longer);
  if (!assembled) throw new Error("not assembled");
  assembled.setUndoEnabled(false);
  assembled.initialize(false);
  const now = performance.now.bind(performance);
  let skew = 0;
  performance.now = () => now() + skew;
  const end = await execute(assembled, {
    read: async () => {
      skew += 60_000;
      return "x";
    },
    write: () => {},
    signal: new AbortController().signal,
  });
  performance.now = now;
  same("a minute that the reader takes does not end it", end, { by: "exit", code: 0 });
}

// A page's hidden setup stands before the reader's code: the lines named are the reader's.
{
  const setup = local(
    ".macro print (%c)\nli a0, %c\nli a7, 11\necall\n.end_macro\n.data\nhidden: .word 1, 2\n.text\nmv s7, s7\ncheck: lw t0, (a0)\nret\n",
  );
  const firstLine = 11;
  const of = (text: string) => program(setup + local(text), { firstLine });
  const run = (text: string) => of(text)("run");
  const own = await run("main: print ('k')\nli t0, 0\nlw t0, (t0)\n.globl main\n");
  same(
    "a macro of the page's setup, and a fault at the reader's line",
    [own.stdout, own.stderr, own.problems[0]?.range.start.line],
    ["k", "line 3: Nothing is at the address 0x00000000\n", 13],
  );
  const hidden = await run("main: li a0, 0\ncall check\n.globl main\n");
  same(
    "a fault in the setup",
    hidden.stderr,
    "line 10 of the page's setup: Nothing is at the address 0x00000000\n",
  );
  const wrong = await run("nop\nmovx t0, t1\n");
  same(
    "an error of the text",
    wrong.stderr,
    "line 2: `movx` is no instruction, and no macro before this line\n",
  );

  const outputs = of(
    `.data\nown: .word 3\n.text\n.globl main\nmain: print ('k')\nla t1, own\nsw t1, (t1)\n${EXIT}`,
  );
  const machine = (await outputs("listing")).text.split("\n");
  same(
    "the machine code starts at the reader's first line",
    [
      machine.filter((line) => /hidden|check|s7|lw|jr/.test(line)),
      machine.filter((line) => /^\S+:$|^\.|^1001/.test(line)),
      machine.filter((line) => line.includes("print")).length,
    ],
    [[], [".text", "main:", ".data", "own:", "10010008  00000003"], 1],
  );
  const included = "The page's setup is a part of this program: what it did is shown too.";
  const [registers, memory] = [await outputs("registers"), await outputs("memory")];
  same(
    "the registers and the memory say that the setup is a part of them",
    [registers.text, memory.text, registers.tables[0]?.filter((row) => row.includes("s7"))],
    [included, included, []],
  );
  const data = program(local(`.data\nhidden: .word 1\n.text\n${EXIT}`), { firstLine: 2 });
  same("and nothing of one that has only data", (await data("registers")).text, "");
}

// Hover and completion, in a text and at a place in it.
{
  const editor = await startPackage(dir, { roles: ["lsp"], variant: 0 });
  const at = async (method: string, text: string, line: number, character: number) =>
    editor.request(`textDocument/${method}`, {
      textDocument: { uri: editor.open(text) },
      position: { line, character },
    });
  const hover = async (text: string, line: number, character: number) =>
    ((await at("hover", text, line, character)) as { contents: { value: string } } | null)?.contents
      .value ?? "";
  const call = await hover(local("li a7, 5\n"), 0, 8 - (riscv ? 1 : 0));
  expect(
    "hover on the number of a system call",
    call.startsWith("System call 5, ReadInt. Reads a line"),
    () => call,
  );
  const items = (await at("completion", ".macro mine (%a)\n.end_macro\nmi\n", 2, 2)) as
    | { label: string }[]
    | { items: { label: string }[] };
  const labels = (Array.isArray(items) ? items : items.items).map(({ label }) => label);
  expect("completion of a macro's name", labels.includes("mine"), () => labels.slice(0, 20));
  if (riscv) {
    const wide = '.attribute arch, "rv64gc"\n';
    const advice = "This is for 64 bits: `.attribute";
    same(
      "hover on an instruction for 64 bits, in a program that has none and in one that has",
      [
        (await hover("addw t0, t1, t2\n", 0, 2)).includes(advice),
        (await hover(`${wide}addw t0, t1, t2\n`, 1, 2)).includes(advice),
        (await hover("add t0, t1, t2\n", 0, 2)).includes(advice),
      ],
      [true, false, false],
    );
  }
  await editor.close();
}

// What does not assemble: what is said, at which text.
for (const [name, text, at, said] of [
  ["operands that are missing", "add t0, t1", "add", /^`add` has other operands: `add /],
  [
    "an operand of another kind",
    "add t0, 5.5, t1",
    "5.5",
    /^`5\.5` cannot stand here, as an operand of `add`$/,
  ],
  ["a name that nothing has", "nop\nj nowhere", "nowhere", /^Nothing here is called `nowhere`$/],
  ["a label twice", "ab: nop\nab: nop", "ab", /^`ab` is already defined$/],
  [
    "a directive of GNU's assembler",
    ".data\n.long 1",
    ".long",
    /^`\.long` is no directive of [RM]ARS: write `\.word`$/,
  ],
  ["an instruction among the data", ".data\nnop", "nop", /`\.text` starts the instructions$/],
  ["data among the instructions", "nop\n.word 1", ".word", /`\.data` starts the data$/],
  ["another file", '.include "x.s"', '.include "x.s"', /^There is no other file to read here$/],
  ["an open string", '.data\n.asciz "a', '.asciz "a', /^This string has no closing quote$/],
  ["an open macro", ".macro m\nnop", ".macro m", /^This macro has no `\.end_macro`$/],
  ["a macro of itself", ".macro m\nm\n.end_macro\nm", "m", /^This macro uses itself$/],
  [
    "macros that double each other",
    `.macro m0\nnop\n.end_macro\n${Array.from({ length: 40 }, (_, i) => `.macro m${i + 1}\nm${i}\nm${i}\n.end_macro\n`).join("")}m40`,
    "nop",
    /^Macros and \.eqv make too much of this program$/,
  ],
  [
    "names that double each other",
    `.eqv A0 1 1\n${Array.from({ length: 40 }, (_, i) => `.eqv A${i + 1} A${i} A${i}\n`).join("")}li A40`,
    "li A40",
    /^Macros and \.eqv make too much of this program$/,
  ],
  [
    "more data than there is memory",
    ".data\n.space 70000000",
    ".space 70000000",
    /^The memory has no room for so many bytes$/,
  ],
  [
    "a value too often",
    ".data\n.word 0:100000000",
    ".word 0:100000000",
    /^A value can be repeated 1000000 times at most$/,
  ],
  [
    "a byte too large",
    ".data\n.byte 255, 256",
    "256",
    /^`256` does not fit here: `\.byte` takes -128 to 255$/,
  ],
  ["a byte too small", ".data\n.byte -128, -129", "-129", /^`-129` does not fit here/],
  ["half a word too large", ".data\n.half 0xffff, 0x10000", "0x10000", /takes -32768 to 65535$/],
  [
    "a word too large",
    ".data\n.word 0xffffffff, 4294967296",
    "4294967296",
    /takes -2147483648 to 4294967295$/,
  ],
  ["an address in a byte", ".data\na: .byte a", ".byte a", /^An address has 4 bytes and does not/],
  ["a section that is none", ".section .mine", ".section .mine", /^`\.mine` is no section here/],
  ["a binary number", "li t0, 0b101", "0b101", /^`0b101` is no number here: write `0x5`$/],
  ["text for a number", '.data\n.byte "ab"', '.byte "ab"', /^`"ab"` is not a valid/],
  [
    "other parameters of a macro",
    ".macro m (%r)\nli %r, 1\n.end_macro\nm (t0, t1)",
    local("m (t0, t1)"),
    /^`m` is a macro with other parameters/,
  ],
  ...either(
    [
      ["a number that does not fit", "addi t0, t0, 5000", "5000", /^`5000` does not fit here/],
      [
        "an instruction for 64 bits",
        "nop\nld t0, 0(sp)",
        "ld",
        /^This is for 64 bits: `\.attribute arch, "rv64gc"` at the top makes a program one$/,
      ],
      ["a number for 64 bits", "li t0, 0x123456789", "0x123456789", /^This is for 64 bits/],
      [
        "another attribute",
        ".attribute stack_align, 16",
        ".attribute stack_align, 16",
        /^`\.attribute` says here only/,
      ],
      [
        "a branch too far",
        `beqz t0, far\n${"nop\n".repeat(1100)}far: nop`,
        "beqz t0, far",
        /branch around a `j`$/,
      ],
    ],
    [
      ["a number that does not fit", "sll $t0, $t0, 32", "32", /^`32` does not fit here/],
      [
        "two instructions in a delay slot",
        ".set noreorder\na: b a\nli $t0, 0x12345\nb a\nli $t0, 1",
        "li $t0, 0x12345",
        /^This stands for more than one instruction/,
      ],
      ["a register of the wrong kind", "ctc1 $t0, $31", "$31", /: write `\$f31`$/],
      [
        "a branch outside `.set noreorder`",
        "beqz $t0, a\n.set noreorder\na: b a\nnop",
        "beqz $t0, a",
        /^This branch has a delay slot here too/,
      ],
    ],
  ),
] as [string, string, string, RegExp][]) {
  const source = local(text);
  const { problems, program } = assemble(one, dialect, source);
  const errors = problems.filter((p) => p.severity === 1);
  const { start, end } = errors[0]?.range ?? { start: { line: 0, character: 0 }, end: undefined };
  const marked = source.split("\n")[start.line]?.slice(start.character, end?.character) ?? "";
  expect(
    `said of ${name}`,
    !program && errors.length === 1 && marked === at && said.test(errors[0]?.message ?? ""),
    () => ({ marked, problems }),
  );
}
const taken: Record<string, string> = {
  "numbers with and without a sign": ".data\n.byte 255, -128\n.half 65535, -32768\n",
  "a label and a number after it": ".data\na: .word a, -1, a , -1\n",
  "line ends of two characters": "nop\r\necall\r\n",
  ...(riscv
    ? {
        "a program for 64 bits": '.attribute arch, "rv64gc"\nld t0, 0(sp)\nli t1, 0x123456789\n',
        "the manual's forms": `fence
fence rw, w
fence iorw, iorw
csrw frm, t0
csrs fflags, t0
csrc fcsr, t0
fsrmi 1
fsrmi t0, 1
fsflagsi 0
`,
      }
    : {}),
};
for (const [name, text] of Object.entries(taken)) {
  const { problems, program } = assemble(one, dialect, local(text));
  same(`taken: ${name}`, [problems, !!program], [[], true]);
}
if (riscv) {
  const { problems } = assemble(one, dialect, "ld t0, (sp)\nmovx t0, t1\n");
  same(
    "what only a program for 64 bits has, beside another error",
    problems.map(({ message }) => message.split(/[:,]/)[0]),
    ["This is for 64 bits", "`movx` is no instruction"],
  );
}

// A simulator that has had other programs, right and wrong, assembles as a new one does.
{
  const texts = [
    ...[either("search", "binary"), either("turn", "smooth"), "input"].map((name) =>
      readFileSync(join(dir, `examples/${name}.s`), "utf8"),
    ),
    local(".macro m (%a)\nli t0, %a\n.end_macro\n.eqv N, 4\nm (N)\nm (5, 6)\n"),
    readFileSync(join(dir, `examples/${either("wide", "delay")}.s`), "utf8"),
    local("m: nop\nN: j N\nj m\n"),
    readFileSync(join(dir, `examples/${either("search", "binary")}.s`), "utf8"),
  ];
  const all = (simulator: () => typeof one) =>
    texts.map((text) => {
      const { problems, program: got } = assemble(simulator(), dialect, text);
      return [problems, got ? listing(got, dialect, text, 0, new Set()) : []];
    });
  same(
    "one simulator after another program is as a new one",
    all(() => one),
    all(fresh),
  );
}

// Nor does what an earlier program left show in the next one, wherever that ended.
{
  const x = ".data\nx: .word 7\n.text\n";
  // Each changes what it can: registers, counters, flags, the memory, the heap, a reservation.
  const change = either(
    `${x}la s0, x
lr.w s1, (s0)
li a0, 4096
li a7, 9
ecall
sw a0, (a0)
sw a0, -400(sp)
li s2, 0x10018000
sw s2, (s2)
li t1, 0x7f
csrw fcsr, t1
csrw uscratch, t1
fcvt.d.w ft0, t1
fcvt.d.w fs1, t1
li a0, 1
li a1, 5
li a7, 40
ecall
`,
    `${x}la $s0, x
ll $s1, ($s0)
li $a0, 4096
li $v0, 9
syscall
sw $v0, ($v0)
sw $v0, -400($sp)
li $s2, 0x10018000
sw $s2, ($s2)
mult $s2, $s2
mtc1 $s2, $f0
mtc1 $s2, $f21
c.eq.s 3, $f0, $f0
mtc0 $s2, $14
li $a0, 1
li $a1, 5
li $v0, 40
syscall
`,
  );
  const handler = either(
    "la t1, h\ncsrw utvec, t1\ncsrsi ustatus, 1\nlw t0, (zero)\nh: j h\n",
    "lw $t0, ($zero)\n.ktext 0x80000180\nh: j h\n",
  );
  /** Programs, and after how many instructions they are left; without a number they run to their end. */
  const earlier: [name: string, text: string, instructions?: number][] = [
    ["one that ended", `${change}${local(EXIT)}`],
    ["one that failed", `${change}${either("lw t0, (zero)", "lw $t0, ($zero)")}\n`],
    ["one stopped in its handler", `${change}${handler}`, 1000],
    ...(riscv
      ? ([["one for 64 bits", `.attribute arch, "rv64gc"\nli t0, 0x123456789a\nli sp, 0\n`]] as [
          string,
          string,
        ][])
      : ([["one stopped before a delay slot", ".set noreorder\nb a\nnop\nnop\na: nop\n", 1]] as [
          string,
          string,
          number,
        ][])),
  ];
  const look = either(
    `${x}la t0, x
li t1, 5
sc.w s1, t1, (t0)
lw s2, x
li s3, 0x10018000
lw s4, (s3)
lw s5, -400(sp)
li a0, 4
li a7, 9
ecall
mv s6, a0
lw s7, (s6)
csrr s8, fcsr
csrr s9, uscratch
csrr s10, utvec
csrr s11, ustatus
rdcycle t2
rdinstret t3
li a7, 41
li a0, 1
ecall
sw a0, x, t6
li a0, 0
lw t4, (zero)
`,
    `${x}la $t0, x
lw $s2, x
li $s3, 0x10018000
lw $s4, ($s3)
lw $s5, -400($sp)
li $a0, 4
li $v0, 9
syscall
move $s6, $v0
lw $s7, ($s6)
mfc0 $t2, $12
mfc0 $t3, $13
mfc0 $t4, $14
li $v0, 41
li $a0, 1
syscall
sw $a0, x
li $a0, 0
lw $t4, ($zero)
`,
  );
  /** What a program leaves, and the number it stored at `x`. */
  const after = async (simulator: typeof one, text: string) => {
    const ran = await runProgram(simulator, dialect, text, ["a"], silent);
    if (Array.isArray(ran)) throw new Error(ran[0]?.message);
    const at = ran.program.getAddressOfLabel("x");
    const stored = Array.from(ran.program.readMemoryBytes(at, 4)).join(" ");
    const code = `${text}\n${either("", "c.eq.s $f0, $f0")}`;
    const state = [
      report(ran, dialect, text, 0),
      ran.instructions,
      ran.program.programCounter,
      dialect.bits(ran.program).map(String),
      dialect.floatingCells(ran.program),
      dialect.rest(ran.program, code),
      memory(ran)().map((item) => JSON.stringify(item).replace(/\["0x10010000".*?\]/, "")),
    ];
    return { state, stored };
  };
  const wanted = (await after(fresh(), look)).state;
  // `look` stores the next random number of the generator that `change` starts.
  const seeded = await after(
    fresh(),
    `${change}${either("li a0, 1\nli a7, 41\necall\nsw a0, x, t6", "li $a0, 1\nli $v0, 41\nsyscall\nsw $a0, x")}\n${local(EXIT)}`,
  );
  const used = fresh();
  for (const [name, text, instructions] of earlier) {
    const program = instructions === undefined ? undefined : assemble(used, dialect, text).program;
    if (program) {
      program.initialize(false);
      const reason = await program.simulateWithLimit(instructions as number);
      if (reason !== STOP.limit) throw new Error(`${name}: ${reason}`);
    } else await runProgram(used, dialect, text, [], silent);
    const { state, stored } = await after(used, look);
    same(`a program after ${name}`, [state, stored === seeded.stored], [wanted, false]);
  }
}

// The help and the colours.
{
  const known = instructions(one, dialect);
  const names = [...known.keys()];
  expect(`help for ${names.length} instructions`, names.length > 150, () => names);
  const bad = [...known].filter(
    ([, { summary }]) =>
      !/^[^a-z].{8,}[.!?]$/s.test(summary) || /undefined(?! results)| {2}/.test(summary),
  );
  same("each says what it does", bad, []);

  const wrong = Object.entries(dialect.directives).flatMap(([name, { forms }]) =>
    forms
      .map((form) =>
        name === ".macro"
          ? `${form}\n.end_macro\n`
          : name === ".end_macro"
            ? `.macro m\n${form}\n`
            : name === ".attribute"
              ? `${form}\n`
              : `.data\nlabel: .word 0\n${form}\n`,
      )
      .map((text) => [text, assemble(one, dialect, `${text}.text\nmain: nop\n`).problems])
      .filter(([, problems]) => problems?.length),
  );
  same(
    `each of the ${Object.keys(dialect.directives).length} directives does what its help shows`,
    wrong,
    [],
  );

  const lone = Object.keys(dialect.registers).filter(
    (name) =>
      ![...dialect.whole, ...dialect.floating].some((all) => all.includes(name)) &&
      !(riscv && !assemble(one, dialect, `csrr t0, ${name}`).problems.length),
  );
  same("each register of the help is one", lone, []);
  same(
    "each register has help",
    [...dialect.whole, ...dialect.floating]
      .map(([name = ""]) => name)
      .filter((name) => !(name in dialect.registers)),
    [],
  );

  const grammar = JSON.parse(readFileSync(join(dir, `${id}.tmLanguage.json`), "utf8")) as Grammar;
  const highlighter = new Highlighter([grammar]);
  const classes = (name: string) =>
    highlighter
      .tokenize(grammar.name, `        ${name} x`)
      .find((t) => t.from <= 8 && t.to >= 8 + name.length)?.classes;
  const macro = classes("mymacro");
  same(
    "a colour for each, not a macro's",
    [...names, ...Object.keys(dialect.directives)].filter(
      (name) => !classes(name) || classes(name) === macro,
    ),
    [],
  );
}

// Runs do not make the next ones slower. Each stands beside one of the same loop in a simulator
// here that no other shares its script with (simulator.ts): what else the machine does slows both.
{
  const text = local(`.data
x: .word 0
.text
la t3, x
li t0, 200000
loop: lw t1, (t3)
addi t1, t1, 1
sw t1, (t3)
addi t0, t0, -1
bnez t0, loop
${EXIT}`);
  const host = await startPackage(dir, { roles: ["outputs"], variant: 0 });
  const run = program(text, { host });
  const alone = fresh();
  /** The processor's time for it, in ms. */
  const spent = async (work: () => Promise<unknown>) => {
    const before = process.cpuUsage();
    await work();
    const { user, system } = process.cpuUsage(before);
    return Math.round((user + system) / 1000);
  };
  const inWorker: number[] = [];
  const here: number[] = [];
  for (let i = 0; i < 20; i++) {
    inWorker.push(await spent(() => run("run")));
    here.push(await spent(() => runProgram(alone, dialect, text, [], silent)));
  }
  await host.close();
  // Of the last ten, since a run may meet a slower processor than the next. They took four times as
  // long when all simulators shared one evaluation of the script.
  const [late = 0, best = 0] = [inWorker, here].map((all) =>
    all.slice(-10).reduce((sum, ms) => sum + ms, 0),
  );
  expect("the twentieth run is as fast as in a simulator alone", late < 2 * best, () => ({
    inWorker,
    here,
  }));
}

same("no promise failed unheard", unhandled.map(String), []);
await workers.close();
await asking.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
