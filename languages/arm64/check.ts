/**
 * Checks the ARM package's behaviour beyond the conformance kit's, under
 * Node.js in the world the sandbox frame gives a worker. Run by the
 * `arm64-behaviour` check:
 *
 *   node languages/arm64/check.ts <package-dir>
 *
 * The kit proves the workers answer; this proves what they answer: the five
 * outputs of one run, the reader's input, the calls of Linux, each way a program
 * stops, runs at the same time, what is said of a text that does not assemble, and that the help and
 * the grammar cover every instruction that runs here. Whether the instructions do
 * what they should is reference.ts's.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInThisContext } from "node:vm";
import { startPackage } from "@paidia/core/conformance";
import { type Grammar, Highlighter } from "@paidia/core/highlight";
import { type Item, type Range, TRACE_KIND } from "@paidia/protocol";
import type { SimTool } from "./asim.ts";
import { Assembler } from "./assembler.ts";
import { execute } from "./execute.ts";
import { DIRECTIVES, help, INSTRUCTIONS } from "./instructions.ts";
import { machineOn } from "./machine.ts";
import { stepMarks } from "../steps.ts";
import { stepText, type TraceData } from "../trace.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: check.ts <package-dir>");

const workers = await startPackage(dir, { roles: ["outputs"], variant: 0 });
/** The same on a page that can ask the reader while a program runs: these are the reader's lines. */
const asking = await startPackage(dir, {
  roles: ["outputs"],
  variant: 0,
  features: { input: ["typed", "later"] },
});

interface Produced {
  status: string;
  stdout: string;
  stderr: string;
  problems: { range: Range; message: string }[];
  verdicts: { name: string; ok: boolean; message?: string }[];
  /** Each table's rows, joined by spaces. */
  tables: string[][];
  /** Each step as its title, its table's rows and its texts. */
  steps: string[];
  /** What points where after each step, and whose places the stack has. */
  marks: string[][];
  more: boolean;
  text: string;
}

let count = 0;
/** Opens a text and gives what produces its outputs, in the order of a run. */
function program(
  text: string,
  stdin?: string,
  host = workers,
  uri = host.open(text, { uri: `playground:///check/p${++count}.s` }),
) {
  return async (output: string): Promise<Produced> => {
    const { status, items } = await host.produce(
      {
        output,
        textDocument: { uri },
        trigger: output === "listing" ? "change" : "run",
        ...(stdin === undefined || output !== "run" ? {} : { stdin }),
      },
      { timeoutMs: 60_000 },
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
      verdicts: of<Produced["verdicts"]>("application/vnd.playground.verdicts+json").flat(),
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

/** The assembler and the machine themselves, for what the workers do not tell. */
const assembler = new Assembler(new WebAssembly.Module(readFileSync(join(dir, "assembler.wasm"))));
const asim = readFileSync(join(dir, "asim.js"), "utf8");
const Machine = machineOn(runInThisContext(`${asim}\nSimTool`) as SimTool);

let failed = 0;
function expect(name: string, condition: boolean, detail: () => unknown) {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${JSON.stringify(detail(), null, 1).slice(0, 3000)}`);
  }
}

// The steps.
{
  const small = await program(`        ldr x1, there
        subs x1, x1, #5
        b.eq on
        nop
on:     bl keep
        mrs x2, console
        msr console, x2
        udiv x3, x1, x1
        hlt #1
keep:   str x30, [sp, #-16]!
        mov x0, #40
        adr x4, there
        add x4, x4, #4
        strh w0, [x4]
        ldr x30, [sp], #16
        ret
        .data
there:  .quad 5
`)("steps");
  expect(
    "a step has its statement, what changed, what it printed, where it goes, and the end",
    small.steps.join("\n") ===
      [
        "ldr x1, there | x1: 5, was 0",
        "subs x1, x1, #5 | x1: 0, was 5 | flags: Z C, was none",
        "b.eq on | Goes on at line 5.",
        "bl keep | x30: 0x14 (on+4), was 0 | Goes on at line 10.",
        // 40 is a number here, though also the address of `keep`, and the address stays one on the stack.
        "str x30, [sp, #-16]! | sp: 0x11040, was 0x11050 | 0x11040: 0x14 (return to on+4), new | 0x11048: 0, new",
        "mov x0, #40 | x0: 40, was 0",
        "adr x4, there | x4: 0x40 (there), was 0",
        "add x4, x4, #4 | x4: 0x44 (there+4), was 0x40",
        "strh w0, [x4] | 0x44 there+4: 40, was 0",
        "ldr x30, [sp], #16 | sp: 0x11050, was 0x11040",
        "ret | Goes on at line 6.",
        "mrs x2, console",
        'msr console, x2 | Prints "\\u0000".',
        "udiv x3, x1, x1",
        "hlt #1 | Stopped by `hlt #1` on line 9.\n",
      ].join("\n"),
    () => small,
  );
  expect(
    "a step says what points where, and whose places the stack has",
    small.marks[8]?.join("\n") ===
      ["x4 -> 0x44 there+4", "sp -> 0x11040", "0x11040 is keep's"].join("\n"),
    () => small.marks,
  );
  const macro = await program(
    ".macro two r\nadd \\r, \\r, #1\nadd \\r, \\r, #1\n.endm\ntwo x3\nhlt #0\n",
  )("steps");
  expect(
    "the steps of a macro are told apart",
    macro.steps[0] === "two x3 (1/2) | x3: 1, was 0" &&
      macro.steps[1] === "two x3 (2/2) | x3: 2, was 1",
    () => macro.steps,
  );
  const endless = await program("loop: add x0, x0, #1\nb loop\n")("steps");
  expect(
    "a program without an end has a thousand steps, and more",
    endless.steps.length === 1000 && endless.more && endless.status === "ok",
    () => [endless.steps.length, endless.more, endless.status],
  );
  const read = program(
    `mrs x0, console
msr console, x0
hlt #0
`,
    "k",
  );
  await read("run");
  const steps = (await read("steps")).steps;
  expect(
    "the steps read what the run was given",
    steps[0] === "mrs x0, console | x0: 107, was 0" && steps[1] === 'msr console, x0 | Prints "k".',
    () => steps,
  );
}

// The outputs of one run.
{
  const of = program(`        mov x1, #-2
        adr x2, there
        str x1, [x2]
        mov w3, #'h'
        strb w3, [x2, #8]
        mov w3, #'i'
        strb w3, [x2, #9]
        cmp x1, #0
        mrs x19, cycles
        hlt #0
        .bss
there:  .space 16
        .mverify there, 0xfffffffe, 0xffffffff
`);
  const run = await of("run");
  expect(
    "a run with checks: silent, each word a verdict",
    run.status === "ok" && !run.stdout && !run.stderr && run.verdicts.every((v) => v.ok),
    () => run,
  );
  expect(
    "the checked words are named by their label",
    run.verdicts.map((v) => v.name).join() === "0x28 (there),0x2c (there+4)",
    () => run.verdicts,
  );
  const registers = await of("registers");
  expect(
    "the registers it names, and the flags",
    registers.tables[0]?.join() === "x1 0xfffffffffffffffe -2,x2 0x28 40,x3 0x69 105,x19 0x9 9" &&
      registers.tables[1]?.join() === "1 0 1 0 0x24 10",
    () => registers,
  );
  const memory = await of("memory");
  expect(
    "the memory it wrote, text as text",
    memory.tables[0]?.join("|") === '0x28 there 0xfffffffffffffffe -2|0x30 there+8 68 69 "hi"',
    () => memory,
  );
  const again = await of("registers");
  expect(
    "asked again, the registers are a new run's",
    again.tables.join() === registers.tables.join(),
    () => again,
  );
}
{
  const of = program(
    'one = 1\nloop: mov x0, #one\n b loop\n.data\nd: .word 1, 2\n.asciz "ab"\ne: .space 20\n',
  );
  const listing = await of("listing");
  expect(
    "the machine code beside its lines, data as its bytes",
    listing.text ===
      [
        ".text",
        "loop:",
        "00000000  d2800020  mov x0, #one",
        "00000004  17ffffff  b loop",
        ".data",
        "d:",
        "00000008  01 00 00 00 02 00 00 00",
        "00000010  61 62 00  ab.",
        "e:",
        "00000013  20 bytes of 0",
      ].join("\n"),
    () => listing.text,
  );
  const wrong = await program("mov x0, #1\nadd x0\n")("listing");
  expect(
    "no machine code of a program with errors",
    wrong.status === "error" && wrong.stderr.startsWith("line 2: An operand is missing"),
    () => wrong,
  );
}
{
  const of = program(
    ".cache 4, 2, 2, lru, writeback\nadr x1, a\nldr x0, [x1]\nldr x0, [x1, #8]\nhlt #0\n.data\n.balign 8\na: .quad 1, 2\n",
  );
  await of("run");
  const memory = await of("memory");
  expect(
    "what a cache would have held",
    memory.text === "The program wrote nothing to the memory." &&
      memory.tables[0]?.[0] ===
        "4 words, 2 lines, 2 ways, lru, writeback 3 of 4 1 of 2 none 66.7 %",
    () => memory,
  );
}

// Input: every key, then 0; a program that waits past the end stops.
{
  const echo = "loop: mrs x0, console\ncbz x0, end\nmsr console, x0\nb loop\nend: hlt #0\n";
  const p = await program(echo, "né\n\u{1F600}x")("run");
  expect(
    "the keys of the input, then 0",
    p.status === "ok" && p.stdout === "né\n\u{1F600}x\n",
    () => p,
  );
  // The field's text is the whole input, also where the page could ask.
  const field = await program(echo, "field", asking)("run");
  expect(
    "text in the input field is read, and no more asked",
    field.stdout === "field\n",
    () => field,
  );
  // Its registers are of a run with the same input, however many other programs ran since.
  const one = program("mrs x0, console\nhlt #0\n", "k");
  await one("run");
  for (const n of [1, 2, 3, 4]) await program(`hlt #${n}`)("run");
  const late = await one("registers");
  expect("the input of a program is kept", late.tables[0]?.join() === "x0 0x6b 107", () => late);
  const none = await program(echo)("run");
  expect("no input is an end", none.status === "ok" && none.stdout === "", () => none);
  const polls = await program("loop: mrs x0, console\nb loop\n", "a")("run");
  expect(
    "one that waits for a key after the end stops there",
    polls.status === "ok" &&
      /^Stopped on line [12]: it reads on, and the input has ended\.\n$/.test(polls.stderr),
    () => polls,
  );
}

// The calls of Linux. What they answer and leave was compared once with Linux itself (L51).
{
  // `call 64, 1, buffer, 3`: a call with its number and arguments.
  const CALL =
    ".macro call number, file, buffer, size\nmov x0, \\file\nadr x1, \\buffer\nldr x2, =\\size\nmov x8, \\number\nsvc #0\n.endm\n";
  const EXIT = "\nmov x0, #0\nmov x8, #93\nsvc #0\n";
  // Each call's result is kept from x20 on.
  const of = program(
    `${CALL}cmp x0, #1
call 64, 1, text, 2             // cuts é
mov x20, x0
call 64, 2, text, 3
call 64, 1, text+2, 5
mrs x21, nzcv
call 64, 1, text, 9000          // more than there is
mov x22, x0
call 64, 3, text, 1
mov x23, x0
call 63, 1, text, 1
mov x24, x0
mov x0, #1
mov x1, #0x800
svc #0                          // read, of a wrong descriptor and address
mov x25, x0
mov x0, #2
mov x8, #64
svc #0
mov x26, x0
mov x0, #2
mov x2, #0
svc #0
mov x27, x0${EXIT}
.data
text: .ascii "né€\\n"
`,
  );
  const wrote = await of("run");
  expect(
    "write: both streams, a character cut between two calls whole",
    wrote.status === "ok" && wrote.stdout === "né€\nné€\n" && wrote.stderr === "né",
    () => wrote,
  );
  const x = new Map(
    ((await of("registers")).tables[0] ?? []).map((row) => {
      const [name, , value] = row.split(" ");
      return [name, value] as const;
    }),
  );
  const results = ["x20", "x21", "x22", "x23", "x24", "x25", "x26", "x27"].map((r) => x.get(r));
  expect(
    "the counts, -EBADF and -EFAULT in x0; the flags and x8 as they were",
    results.join() === "2,2147483648,7,-9,-9,-9,-14,0" && x.get("x8") === "93",
    () => ({ results, x: [...x] }),
  );

  const read = program(
    `${CALL}call 63, 0, buffer, 4
mov x20, x0
mrs x21, console
call 63, 0, buffer+4, 100       // the rest of the line
mov x22, x0
call 63, 0, fixed, 100
mov x23, x0
call 63, 0, last-3, 100         // up to the end of the memory
mov x24, x0
call 63, 0, buffer+8, 100
mov x25, x0
call 63, 0, buffer, 100
mov x26, x0
call 64, 1, buffer, 10${EXIT}
.section .rodata
fixed: .byte 0
.bss
buffer: .space 20
last:
`,
    "né!€und\nzwei",
  );
  const got = await read("run");
  const memory = await read("memory");
  const registers = await read("registers");
  expect(
    "read: a line at a time, what the buffer holds of it, shared with the console; 0 at the end",
    got.stdout === "né!und\ni\n" &&
      registers.tables[0]?.filter((row) => /^x2\d/.test(row)).join() ===
        "x20 0x4 4,x21 0x20ac 8364,x22 0x4 4,x23 0xfffffffffffffff2 -14,x24 0x3 3,x25 0x2 2,x26 0x0 0",
    () => ({ got, registers }),
  );
  expect(
    "the memory shows what was read",
    memory.tables[0]?.some((row) => row.includes('buffer+3 21 75 6e 64 0a 69 0a "!und\\ni\\n"')) ===
      true,
    () => memory,
  );
  const both = `${CALL}first: mrs x0, console
cbz x0, end
msr console, x0
cmp x0, #'\\n'
b.ne first
again: call 63, 0, line, 256
cbz x0, end
mov x2, x0
mov x0, #1
mov x8, #64
svc #0
b again
end:${EXIT}.bss
line: .space 256
`;
  const asked = await program(both, "", asking)("run");
  expect(
    "an empty input field asks the reader, for the console and for `read`",
    asked.stdout === "typed\nlater\n",
    () => asked,
  );
  const reads = await program(
    "mov x8, #63\nadr x1, a\nmov x2, #1\nloop: mov x0, #0\nsvc #0\nb loop\n.bss\na: .byte 0",
    "a",
  )("run");
  expect(
    "one that reads on after the end stops there",
    reads.status === "ok" &&
      reads.stderr === "Stopped on line 5: it reads on, and the input has ended.\n",
    () => reads,
  );
  const flood = assembler.assemble(
    "adr x1, much\nldr x2, =1500000\nmov x8, #64\nloop: mov x0, #1\nsvc #0\nb loop\n.bss\nmuch: .space 1500000\n",
  );
  const machine = flood.program && new Machine(flood.program);
  const slices = [1, 2].map(() => [
    machine?.run(Number.POSITIVE_INFINITY),
    machine?.printed().map((p) => p.text.length),
  ]);
  expect(
    "a slice ends once it has printed much",
    JSON.stringify(slices) === "[[null,[1500000]],[null,[1500000]]]",
    () => slices,
  );
}

// Each way to stop: the status, what is said, and where.
for (const [name, text, status, said, line] of [
  ["hlt", "hlt #0", "ok", "", undefined],
  ["no instruction", "// nothing yet\n", "ok", "There is no instruction to start at.\n", undefined],
  ["only data", ".data\n.word 1\n", "ok", "There is no instruction to start at.\n", undefined],
  ["a warning of the assembler", '.warning "mine"\nhlt #0', "ok", "line 1: warning: Mine\n", 0],
  ["hlt with a number", "nop\nhlt #3", "ok", "Stopped by `hlt #3` on line 2.\n", undefined],
  ["brk", "brk #1", "ok", "Stopped by `brk #1` on line 1.\n", undefined],
  ["a branch to itself", "b .", "ok", "Stopped: the branch on line 1 goes to itself.\n", undefined],
  ["ret at the top", "ret", "ok", "", undefined],
  [
    "the end of the code",
    "nop\nnop\n",
    "error",
    "line 2: the program runs on past its last instruction here: end it with `hlt`",
    1,
  ],
  [
    "on into data",
    "nop\nb a\n.data\n.word 1\na: .word 2",
    "error",
    "line 2: the program goes on at address 0xc, where there is no instruction",
    1,
  ],
  [
    "a load outside",
    "nop\nldr x0, [x0, #4000]\nhlt #0",
    "error",
    "address 0xfa0 is outside the program's memory, which ends at 0xb",
    1,
  ],
  ["a load past the data", "ldr x0, [x0, #8]\nhlt #0", "error", "address 0x8 is outside", 0],
  [
    "a store into the code",
    "nop\nstr x0, [x0]\nhlt #0",
    "error",
    "line 2: address 0x0 is in the program's code, which nothing may write",
    1,
  ],
  [
    "a store into an instruction among the data",
    "adr x1, c\nldr w2, [x1]\nstrb w2, [x1, #3]\nhlt #0\n.data\nc: add x5, x5, #1",
    "error",
    "line 3: address 0x10 is in the program's code, which nothing may write",
    2,
  ],
  [
    "a load that begins in the data and passes its end",
    "adr x1, v\nldr x0, [x1, #4]\nhlt #0\n.data\nv: .quad 1",
    "error",
    "line 2: the 8 bytes from address 0x10 on pass the end of the program's memory, 0x13",
    1,
  ],
  [
    "a store into what is only read",
    "adr x0, a\nstr x0, [x0]\nhlt #0\n.section .rodata\na: .quad 1",
    "error",
    "address 0xc is in a section that is only read",
    1,
  ],
  [
    "a full stack",
    "f: stp x29, x30, [sp, #-16]!\nbl f\nhlt #0",
    "error",
    "line 1: the stack is full: it has 64 KiB",
    0,
  ],
  ["an empty stack", "ldr x0, [sp], #16\nhlt #0", "error", "nothing is on the stack here", 0],
  [
    "a stack pointer between two multiples of 16",
    "sub sp, sp, #8\nstr x0, [sp]\nhlt #0",
    "error",
    "no multiple of 16",
    1,
  ],
  ["exit", "mov x0, #0\nmov x8, #93\nsvc #0", "ok", "", undefined],
  [
    "exit with a status, of which Linux keeps the low byte",
    "nop\nmov x0, #259\nmov w8, #94\nsvc #0",
    "error",
    "The program ended with exit status 3.\n",
    undefined,
  ],
  [
    "another call of Linux",
    "mov x8, #56\nsvc #0",
    "error",
    "line 2: this calls Linux with the number 56 in `x8`, and that call is not here; there are `read` (63)",
    1,
  ],
  [
    "a call of macOS",
    "mov x16, #4\nsvc #0x80",
    "error",
    "line 2: `svc #0x80` with a number in `x16` calls macOS, which is not here.",
    1,
  ],
  [
    "a wrong check, after exit",
    "mov x8, #93\nsvc #0\n.data\na: .word 1\n.mverify a, 2",
    "error",
    "",
    undefined,
  ],
  ["a wrong check", "hlt #0\n.data\na: .word 1\n.mverify a, 2", "error", "", undefined],
  ["an error of the text", "nop\nfmov d0, #1.0", "error", "line 2: `fmov` does not run", 1],
] as [string, string, string, string, number | undefined][]) {
  const of = program(text);
  const p = await of("run");
  const registers = await of("registers");
  expect(
    name,
    p.status === status &&
      (status === "ok" ? p.stderr === said : p.stderr.includes(said)) &&
      p.problems[0]?.range.start.line === line &&
      registers.status === status &&
      (name === "an error of the text" || registers.tables.length > 0),
    () => ({ p, registers }),
  );
}

// The words that change an operand are explained as that, and as instructions where they are one.
{
  const editor = await startPackage(dir, { roles: ["lsp"], variant: 0 });
  const uri = editor.open(
    "add x0, x1, w2, sxtw #2\nsxtw x0, w1\nadd x0, x1, x2, lsl #3\nmovk x0, #1, lsl #16\nadd x0, x1, #1, lsl #12\n",
  );
  const hover = async (line: number, character: number) =>
    JSON.stringify(
      await editor.request("textDocument/hover", {
        textDocument: { uri },
        position: { line, character },
      }),
    );
  const [operand, instruction] = [await hover(0, 18), await hover(1, 2)];
  expect(
    "hover on `sxtw`",
    operand.includes("Wm, sxtw {#n}") && instruction.includes("sxtw Xd, Wn"),
    () => [operand, instruction],
  );
  const [register, ...numbers] = [await hover(2, 17), await hover(3, 13), await hover(4, 17)];
  expect(
    "hover on `lsl` behind a register and behind a number",
    register?.includes("The register before it") === true &&
      numbers.every((n) => n.includes("The number before it")),
    () => [register, ...numbers],
  );
  await editor.close();
}

// Two documents run at once, each on its own machine, and the worker hears the host meanwhile. A loop
// without an end stops by the package's own limit, and the registers stay.
{
  const of = program("loop: add x0, x0, #1\nb loop\n");
  const endless = of("run");
  const loop = (letter: string) =>
    program(
      `mov x2, #${letter}\nmovz x1, #30, lsl #16\nloop: subs x1, x1, #1\nb.ne loop\nmsr console, x2\nhlt #0\n`,
    );
  const [a, b] = [loop("'a'"), loop("'b'")];
  let ended = false;
  endless.then(() => {
    ended = true;
  });
  const [first, second] = await Promise.all([a("run"), b("run")]);
  const [x, y] = [await a("registers"), await b("registers")];
  expect(
    "two programs run while a third has no end",
    !ended &&
      first.stdout === "a" &&
      second.stdout === "b" &&
      x.tables[0]?.join() === "x1 0x0 0,x2 0x61 97" &&
      y.tables[0]?.join() === "x1 0x0 0,x2 0x62 98",
    () => ({ ended, first, second, x, y }),
  );
  const p = await endless;
  const registers = await of("registers");
  const [, , , , , counted] = (registers.tables[1]?.[0] ?? "").split(" ");
  expect(
    `which ends after 20 seconds (${counted} instructions)`,
    p.status === "error" &&
      /^The program did not end: stopped after 20 seconds/.test(p.stderr) &&
      /^x0 0x[0-9a-f]{5,} \d{6,}$/.test(registers.tables[0]?.[0] ?? ""),
    () => ({ p, registers }),
  );
  const next = await program("mov x0, #'k'\nmsr console, x0\nhlt #0")("run");
  expect("the worker runs the next program", next.stdout === "k", () => next);
}

// Stop: a program that computes ends within its slice.
{
  const { program: loop } = assembler.assemble("b next\nnext: b .-4\n");
  // The signal by the clock: Node.js holds its timers back while a port has messages.
  const stopped = performance.now() + 100;
  const signal = {
    get aborted() {
      return performance.now() >= stopped;
    },
  } as AbortSignal;
  const end = loop
    ? await execute(new Machine(loop), {
        read: async () => null,
        write: () => {},
        signal,
      })
    : undefined;
  const took = performance.now() - stopped;
  expect("Stop ends a program that computes", end?.by === "stopped" && took < 2000, () => ({
    end,
    took,
  }));
}

// What a run was given is kept from its start, for `registers` alone. This program computes for
// longer than a slice before it reads.
{
  const slow = `ldr x1, =2000000
on: subs x1, x1, #1
b.ne on
mrs x20, console
hlt #0
`;
  const read = ({ tables }: Produced) => tables[0]?.find((row) => row.startsWith("x20 "));
  const uri = workers.open(slow, { uri: "playground:///check/given.s" });
  const stop = new AbortController();
  const stopped = workers
    .produce(
      { output: "run", textDocument: { uri }, trigger: "run", stdin: "k\n" },
      { signal: stop.signal },
    )
    .then(
      () => false,
      () => true,
    );
  setTimeout(() => stop.abort(), 0);
  const early = await stopped;
  const alone = await program(slow, undefined, workers, uri)("registers");
  expect(
    "the input of a program stopped before it read is kept",
    early && read(alone) === "x20 0x6b 107",
    () => ({ early, alone }),
  );

  const typing = await startPackage(dir, {
    roles: ["outputs"],
    variant: 0,
    features: { input: ["typed"] },
  });
  const both = program(slow, "", typing);
  const going = both("run");
  await both("registers");
  await going;
  const own = await both("registers");
  await typing.close();
  expect(
    "a run leaves its registers, also if they were asked for while it went on",
    read(own) === "x20 0x74 116",
    () => own,
  );
}

// A page's hidden setup stands before the reader's code: the lines named are the reader's.
{
  const setup = ".macro print char\nmov x0, #\\char\nmsr console, x0\nmov x0, #0\n.endm\n";
  const text = `${setup}print 'k'\nldr x0, [x0, #4096]\nhlt #0\n`;
  const uri = workers.open(text, { uri: "playground:///check/setup.s" });
  const { items } = await workers.produce({
    output: "run",
    textDocument: { uri, text, firstLine: 5 },
    trigger: "run",
  });
  expect(
    "a macro of the page's setup, and the reader's line",
    JSON.stringify(items).includes('"k"') && JSON.stringify(items).includes("line 2: address"),
    () => items,
  );
}

// What does not assemble: what is said, at which text.
for (const [name, text, at, said] of [
  ["a name that is none", "movx x0, #1", "movx", /^`movx` is no instruction of A64/],
  ["both sizes", "add x0, x1, w2", "add x0, x1, w2", /`w` the low 32/],
  ["no floating point", "nop\nfadd d0, d1, d2", "fadd d0, d1, d2", /without floating point/],
  ["no atomics", "ldxr x0, [x1]", "ldxr x0, [x1]", /without atomic loads/],
  ["no vectors in a known one", "ldr q0, [x1]", "ldr q0, [x1]", /^`q0` is a register for/],
  ["an unknown system register", "mrs x0, midr_el1", "mrs x0, midr_el1", /^The system registers/],
  ["a constant for `mov`", "mov x0, #0x12345", "#0x12345", /write `ldr x0, =value`/],
  ["a constant for `w0`", "K = 0x100000005\nmov w0, #K", "#K", /not fit in the 32 bits of `w0`/],
  ["a constant for `add`", "add x0, x0, #5000", "#5000", /from 0 to 4095: put this one/],
  ["a constant for `and`", "and x0, x0, #5", "#5", /ones are one run/],
  ["an offset", "ldrb w0, [x1, #-300]", "#-300", /^The offset must be from -256 to 255, or/],
  ["a shift", "lsl x0, x1, #64", "#64", /^This must be from 0 to 63$/],
  ["an address as a constant", "mov x0, #a\na: nop", "a", /^`a` is an address/],
  [
    "a number for its size",
    ".data\n.byte 300",
    "300",
    /1 byte of `.byte`: `.hword` has 2, `.word`/,
  ],
  ["an address in 2 bytes", ".data\na: .hword a", "a", /^An address does not fit here/],
  ["a missing label", "b nowhere", "nowhere", /^Nothing here is called `nowhere`$/],
  [
    "a missing label in a macro's data",
    "nop\n.macro d n\n.quad \\n\n.endm\nd 5\nd no",
    "d no",
    /^This makes `.quad no`: Nothing here is called `no`$/,
  ],
  [
    "a missing label in a repetition",
    "nop\n.rept 2\n.word no\n.endr",
    ".word no",
    /Nothing here is called `no`$/,
  ],
  [
    "a part of an address that does not link, after one that does",
    "adrp x0, a\nadd x0, x0, :lo12:a\nmovz x1, #:abs_g0:a\na: nop",
    "movz x1, #:abs_g0:a",
    /^This part of an address does not link here/,
  ],
  [
    "data in a section without flags",
    "nop\n.section .mine\n.word 1",
    ".section .mine",
    /not in the memory: write `.section .mine, "aw"`$/,
  ],
  [
    "code in a section without flags",
    'nop\n.section .mine, "", @progbits\nret',
    '.section .mine, "", @progbits',
    /not in the memory: write `.section .mine, "ax"`$/,
  ],
  [
    "a check of more than a word",
    "hlt #0\na: .word 12\n.mverify a, 12\n.mverify a, 0x10000000c",
    ".mverify a, 0x10000000c",
    /^`.mverify` compares words of 32 bits/,
  ],
  ["a label twice", "a: nop\na: nop", "a", /^`a` is already defined$/],
  [
    "a label too far",
    "nop\nadr x0, a\n.data\n.space 2000000\na: .byte 1",
    "adr x0, a",
    /1 MiB away/,
  ],
  [
    "a literal between",
    "ldr x0, a\n.data\n.byte 1\na: .quad 1",
    "ldr x0, a",
    /multiple of the size/,
  ],
  [
    "code after data",
    "nop\n.byte 1\nadd x0, x0, #1",
    "add x0, x0, #1",
    /^This instruction is at 0x5/,
  ],
  ["one register twice", "ldp x0, x0, [sp]", "ldp x0, x0, [sp]", /leaves open.*are the same$/],
  ["a base that is loaded", "ldr x0, [x0], #8", "ldr x0, [x0], #8", /leaves open.*stored$/],
  ["an open macro", ".macro m\nnop", ".macro", /^This has no `.endm`$/],
  ["an open `.if`", ".if 1\nnop", "nop", /^An `.if` before this has no `.endif`$/],
  [
    "in a macro",
    ".macro say c\nmov x0, #\\c\n.endm\nsay 300000",
    "say 300000",
    /^This makes `mov x0, #300000`: `mov` cannot make this constant/,
  ],
  [
    "a macro without an end",
    ".macro m\nnop\nm\n.endm\nm",
    "m",
    /20 deep here, and that is the limit/,
  ],
  ["too many bytes", "nop\n.data\n.space 4000000000", ".space 4000000000", /16 MiB at most$/],
  [
    "a branch to what is not aligned",
    'b over\nm: .asciz "hi"\nover: hlt #0',
    "b over",
    /^`b` goes only to addresses that are a multiple of 4: put `.align 2` before the label$/,
  ],
  [
    "a constant of more than 8 bytes",
    ".quad 0x12345678901234567",
    "0x12345678901234567",
    /^`0x12345678901234567` does not fit in the 8 bytes of `.quad`$/,
  ],
  [
    "an address that does not fit",
    "nop\nv: .word 1, v - 8",
    ".word 1, v - 8",
    /^This address does not fit in the 4 bytes of `.word`$/,
  ],
  [
    "a word for an instruction",
    "nop\n.inst 0xd503201f",
    ".inst 0xd503201f",
    /^`.inst` does not run/,
  ],
  [
    "a constant for `mov` that is defined later",
    "mov w0, #(b-a)<<20\nmov x0, #K+K\na: nop\nb: nop\nK = 1",
    "mov w0, #(b-a)<<20",
    /65535: define `b` and `a` before$/,
  ],
  [
    "an alignment that does not fit",
    "nop\n.data\n.word 1\n.p2align 30\n.word 1",
    ".p2align 30",
    /16 MiB at most$/,
  ],
  [
    "more uses of macros than there may be",
    `nop\n${"msr console, x0\n".repeat(20_000)}msr nzcv, x0\nmovx wrong`,
    "msr nzcv, x0",
    /^More than 20,000 uses of macros and repetitions/,
  ],
  [
    "repetitions in repetitions",
    `nop\n${".rept 2\n".repeat(30)}${".endr\n".repeat(30)}`,
    ".rept 2",
    /^More than 20,000 uses/,
  ],
  [
    "a repetition without an end",
    ".rept 1000000000\nnop\n.endr",
    ".rept 1000000000",
    /grows too large/,
  ],
  [
    "repetitions that fill the assembler's memory",
    `nop\n.rept 5000\n.rept 200\n// ${"-".repeat(600)}\n.endr\n.endr\nmovx wrong`,
    ".rept 5000",
    /grows too large/,
  ],
] as [string, string, string, RegExp][]) {
  const { problems, program } = assembler.assemble(text);
  const { start, end } = problems[0]?.range ?? { start: { line: 0, character: 0 }, end: undefined };
  const marked = text.split("\n")[start.line]?.slice(start.character, end?.character) ?? "";
  const { length } = problems.filter((p) => p.severity === 1);
  expect(
    `said of ${name}`,
    !program && length === 1 && marked === at && said.test(problems[0]?.message ?? ""),
    () => ({ marked, problems }),
  );
}
{
  // ASim's own names in a macro, a string, a comment, as a label and a constant, in capitals.
  const { problems, program: got } = assembler.assemble(`.macro get reg, what
        mrs \\reg, \\what
.endm
        get x0, console         // mrs x0, console
        get x1, cycles
        mRS X2, NZCV
        MSR CONSOLE, X0
        adr x3, console
        hlt #0
cycles = 3
        .data
console: .ascii "msr console, x0"
        .byte cycles
`);
  const image = got && Buffer.from(got.image);
  expect(
    "`console` and `cycles` are registers of `msr` and `mrs` alone",
    problems.length === 0 &&
      image?.toString("latin1", 24) === "msr console, x0\x03" &&
      image?.toString("hex", 0, 16) === "200030d5610030d502423bd5200010d5",
    () => ({ problems, image: image?.toString("hex") }),
  );
  const { program: padded } = assembler.assemble("nop\n.balign 16\n_start: hlt #0\n");
  expect(
    "code is aligned with `nop`, and a program starts at `_start`",
    padded?.entry === 16 &&
      Buffer.from(padded.image).toString("hex", 4, 16) === "1f2003d5".repeat(3),
    () => padded,
  );
  expect(
    "and at `main` if there is no `_start`",
    assembler.assemble("nop\nmain: hlt #0\n").program?.entry === 4,
    () => {},
  );
  const warned = assembler.assemble("mov w0, #~5\nb 4\nb . + 4\nsvc #0\nsvc #0x80\n").problems;
  expect(
    "warnings of a number for a label, and of a call of macOS",
    warned.map((p) => `${p.severity} ${p.range.start.line}`).join() === "2 1,2 4" &&
      /^A plain number here is a distance/.test(warned[0]?.message ?? "") &&
      /calls macOS, which is not here/.test(warned[1]?.message ?? ""),
    () => warned,
  );
  // In the order of the lines: a name defined later, one that is a label, and a difference.
  const late = assembler.assemble(
    "a: adr x0, k\nldr x0, k\ntbz x0, #1, k\nbl k\nadr x0, l\nb.eq b - a\nb: hlt #0\nk = 16\nl = .\n",
  );
  expect(
    "a warning of a number that is an address, as it is known too late",
    late.program !== undefined &&
      late.problems.map((p) => `${p.severity} ${p.range.start.line}`).join() ===
        "2 0,2 1,2 2,2 3,2 5" &&
      late.problems.every((p) => p.message.startsWith("This number is not known yet")),
    () => late,
  );
  const notes = assembler.assemble(
    [
      ...[".GCC.command.line", ".gnu.warning.gets", ".gnu.lto_.opts", ".llvm.lto", ".comment"].map(
        (name) => `.section ${name}\n.asciz "x"\n`,
      ),
      ".text\nhlt #0\n",
    ].join(""),
  );
  expect("notes for tools are left out", notes.program?.image.length === 4, () => notes);
  for (const [name, text] of [
    ["wrong lines", "movx x0\n".repeat(20_000)],
    ["lines that do not run", "fmov d0, #1.0\n".repeat(20_000)],
    ["uses of two macros by each other", ".macro a\nc\nc\n.endm\n.macro c\na\na\n.endm\na\n"],
  ] as const) {
    const { problems } = assembler.assemble(text);
    expect(
      `of too many ${name}, the first, and that there are more`,
      problems.length <= 301 && /^There are more problems/.test(problems.at(-1)?.message ?? ""),
      () => [problems.length, problems.at(-1)],
    );
  }
}

// Every form the help gives runs here, with and without its optional part; every instruction that
// runs has help; and each has a colour, not a macro's.
{
  const VALUES: [RegExp, string][] = [
    [/#-?\d+\.\.(\d+)/g, "#$1"],
    [/#0, 16, 32 or 48/, "#16"],
    [/\bcond\b/, "ne"],
    [/\blabel\b/, "here"],
    [/#(offset|step|lsb|immr)\b/, "#8"],
    [/#(width|bit|n)\b/, "#5"],
    [/#(flags|constant)\b/, "#9"],
    [/#(bits|imms)\b/, "#15"],
    [/=value/, "=0x123456789"],
    ...[..."dnmtab"].map((r, i): [RegExp, string] => [
      new RegExp(`\\b([XW])${r}\\b`, "g"),
      `$1${i}`,
    ]),
  ];
  const statements = ([name, [forms]]: [string, [string, string]]) =>
    forms
      .split(" | ")
      .flatMap((form) =>
        [form.replace(/[{}]/g, ""), form.replace(/\s*\{.*\}/, "")].map((operands) =>
          `${name === "b.cond" ? "b.ne" : name} ${operands}`.replace(/.*/, (one) =>
            VALUES.reduce((text, [what, value]) => text.replace(what, value), one),
          ),
        ),
      );
  const runs = (statement: string) => {
    const { problems } = assembler.assemble(`here: ${statement}\n`);
    return problems.every((p) => p.severity === 2);
  };
  const all = Object.entries(INSTRUCTIONS).map((entry): [string, string[]] => [
    entry[0],
    statements(entry),
  ]);
  const wrong = all.flatMap(([, list]) => list).filter((one) => !runs(one));
  expect(
    `each form of the help runs, of ${all.length} instructions`,
    all.length > 100 && wrong.length === 0,
    () => wrong,
  );
  // What instructions.ts says of W registers.
  const narrow = all
    .filter(([, list]) => /\bX/.test(list[0] ?? "") && !/\bW/.test(list[0] ?? ""))
    .filter(
      ([, list]) =>
        !runs((list[0] ?? "").replace(/\bX(?=\d)(?![^[]*\])/g, "W").replace("#63", "#31")),
    )
    .map(([name]) => name);
  expect(
    "the instructions on 64 bits alone",
    narrow.sort().join() === "adr,adrp,blr,br,ldpsw,ldrsw,ldursw,mrs,msr,ret,rev32,smulh,umulh",
    () => narrow,
  );

  const directives = Object.keys(DIRECTIVES);
  const none = directives.filter((name) =>
    assembler.assemble(name).problems.some((p) => p.message.includes("is no directive")),
  );
  expect(`LLVM has the ${directives.length} directives`, none.length === 0, () => none);

  // The words of the comparison, as LLVM names them: every form that runs is among them.
  const named = new Set(
    [
      ...readFileSync(join(import.meta.dirname, "reference.jsonl"), "utf8").matchAll(
        /"is":"([\w.]+)/g,
      ),
    ].map((m) => m[1] ?? ""),
  );
  const unknown = [...named].filter((name) => !help(name));
  expect(
    `help for the ${named.size} names of what runs`,
    named.size > 80 && !unknown.length,
    () => ({
      unknown,
    }),
  );

  const grammar = JSON.parse(readFileSync(join(dir, "arm64.tmLanguage.json"), "utf8")) as Grammar;
  const highlighter = new Highlighter([grammar]);
  const classes = (name: string) =>
    highlighter
      .tokenize(grammar.name, `        ${name} x0`)
      .find((t) => t.from <= 8 && t.to >= 8 + name.length)?.classes;
  const macro = classes("mymacro");
  const plain = [...named, ...Object.keys(INSTRUCTIONS), ...directives]
    .map((name) => name.replace("b.cond", "b.ne"))
    .filter((name) => !classes(name) || classes(name) === macro);
  expect("a colour for each, not a macro's", macro !== undefined && plain.length === 0, () => ({
    macro,
    plain,
  }));
}

workers.close();
asking.close();
if (failed > 0) console.log(`${failed} failed`);
// The port in ./execute.ts would keep Node.js waiting.
process.exit(failed > 0 ? 1 : 0);
