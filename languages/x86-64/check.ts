/**
 * Checks what the two x86-64 packages do beyond the conformance kit's questions,
 * under Node.js in the world the sandbox frame gives a worker. Run by the
 * `x86-64-behaviour` check:
 *
 *   node languages/x86-64/check.ts <x86-64> <x86-64-gas>
 *
 * The kit proves the workers answer; this proves what they answer: the four
 * outputs of one run, input and arguments, the calls of Linux, each way a program
 * stops, runs at the same time, what is said of a text that does not assemble, and that
 * the help and the grammars cover the instructions. Whether an instruction does
 * what it should is reference.ts's.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";
import { type Grammar, Highlighter } from "@paidia/core/highlight";
import type { Item, Range } from "@paidia/protocol";
import { execute } from "./execute.ts";
import { DIRECTIVES, help, INSTRUCTIONS, register } from "./instructions.ts";
import { open } from "./package.ts";
import type { Syntax } from "./program.ts";

const [nasmPackage, gnuPackage] = process.argv.slice(2);
if (!nasmPackage || !gnuPackage) throw new Error("usage: check.ts <x86-64> <x86-64-gas>");
const directories: Record<Syntax, string> = { nasm: nasmPackage, gnu: gnuPackage };

const start = (directory: string, input?: string[]) =>
  startPackage(directory, {
    roles: ["outputs"],
    variant: 0,
    ...(input ? { features: { input } } : {}),
  });
const workers = { nasm: await start(nasmPackage), gnu: await start(gnuPackage) };
/** The same on a page that can ask the reader while a program runs: these are the reader's lines. */
const asking = await start(nasmPackage, ["typed", "later"]);

interface Produced {
  status: string;
  stdout: string;
  stderr: string;
  problems: { range: Range; severity: number; message: string }[];
  /** Each table's rows, joined by spaces. */
  tables: string[][];
  text: string;
}
interface Given {
  stdin?: string;
  argv?: string[];
  firstLine?: number;
  host?: Awaited<ReturnType<typeof start>>;
}

let count = 0;
/** Opens a text and gives what produces its outputs, in the order of a run. */
function program(syntax: Syntax, text: string, given: Given = {}) {
  const { stdin, argv, firstLine, host = workers[syntax] } = given;
  const uri = host.open(text, { uri: `playground:///check/p${++count}` });
  return async (output: string): Promise<Produced> => {
    const { status, items } = await host.produce(
      {
        output,
        textDocument: { uri },
        trigger: output === "listing" ? "change" : "run",
        ...(firstLine === undefined ? {} : { firstLine }),
        ...(stdin === undefined || output !== "run" ? {} : { stdin }),
        ...(argv === undefined || output !== "run" ? {} : { argv }),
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
      tables: of<{ rows: unknown[][] }>("application/vnd.playground.table+json").map((t) =>
        t.rows.map((row) => row.join(" ")),
      ),
      text: [
        ...of<string>("text/plain"),
        ...of<{ text: string }>("application/vnd.playground.code+json").map((c) => c.text),
      ].join("\n"),
    };
  };
}

/** The assemblers and the machine themselves, for what the workers do not tell. */
const tools = { nasm: open(nasmPackage), gnu: open(gnuPackage) };

let failed = 0;
function expect(name: string, condition: boolean, detail: () => unknown) {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${JSON.stringify(detail(), null, 1).slice(0, 3000)}`);
  }
}

const EXIT = "\nmov eax, 60\nxor edi, edi\nsyscall\n";
/** A program in NASM's syntax: `body` from line 3 on, and then `rest`. */
const nasm = (body: string, rest = "") =>
  `global _start\nsection .text\n_start: ${body}${EXIT}${rest}`;
/** The first line of \`body\`, counted from 0. */
const FIRST = 2;

// The outputs of one run.
{
  const of = program(
    "nasm",
    nasm(
      `mov rbx, -2
mov [there], rbx
mov byte [there+8], 'h'
mov byte [there+9], 'i'
push 7
pop rcx
movsd xmm1, [half]
movaps xmm2, [ones]
vaddps ymm3, ymm2, ymm2
fld qword [half]
cmp rbx, 1`,
      "section .rodata\nalign 16\nones: times 4 dd 1.0\nhalf: dq 0.5\nsection .bss\nthere: resb 16\n",
    ),
  );
  const run = await of("run");
  expect("a run is silent", run.status === "ok" && !run.stdout && !run.stderr, () => run);
  const registers = await of("registers");
  expect(
    "the registers it names, the flags, the vectors and the old unit",
    registers.tables[0]?.join() === "rax 0x3c 60,rcx 0x7 7,rbx 0xfffffffffffffffe -2,rdi 0x0 0" &&
      registers.tables[1]?.[0]?.startsWith("0 1 0 1 0 0 0 0x") === true &&
      registers.tables[2]?.join() ===
        [
          "xmm1 0000000000000000 3fe0000000000000 0.5 0 0 1.75 0 0",
          "ymm2 0000000000000000 0000000000000000 3f8000003f800000 3f8000003f800000 0.007812501848093234 0.007812501848093234 0 0 1 1 1 1 0 0 0 0",
          "ymm3 0000000000000000 0000000000000000 4000000040000000 4000000040000000 2.000000476837158 2.000000476837158 0 0 2 2 2 2 0 0 0 0",
        ].join() &&
      registers.tables[3]?.join() === "st0 0.5",
    () => registers,
  );
  const memory = await of("memory");
  expect(
    "the memory it wrote, text as text, and the stack",
    /^0x[0-9a-f]+ there 0xfffffffffffffffe -2\|0x[0-9a-f]+ there\+8 68 69 "hi"\|0x[0-9a-f]+ stack 0x0+7 7$/.test(
      memory.tables[0]?.join("|") ?? "",
    ),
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
  const listing = await program(
    "nasm",
    'global _start\nsection .text\n_start: mov eax, 1\n.l: jmp .l\ndb "in code"\nsection .data\nd: dd 1, 2\ndb "ab", 0\nsection .bss\ne: resb 20\n',
  )("listing");
  expect(
    "the machine code beside its lines, data as its bytes",
    listing.text.replace(/ +/g, " ") ===
      [
        ".text",
        "_start:",
        "00401000 b8 01 00 00 00 _start: mov eax, 1",
        "_start.l:",
        "00401005 eb fe .l: jmp .l",
        '00401007 69 6e 20 63 6f 64 65 db "in code"',
        ".data",
        "d:",
        "00402000 01 00 00 00 02 00 00 00",
        "00402008 61 62 00 ab.",
        ".bss",
        "e:",
        "0040200c 20 bytes of 0",
      ].join("\n"),
    () => listing.text,
  );
  const gnu = await program(
    "gnu",
    ".globl main\nmain: call f\nret\n.p2align 3\nf: movl $6, %eax\nret\n.long 1\n",
  )("listing");
  expect(
    "in the GNU syntax also what aligns, data in the code, and what calls `main`",
    gnu.text.replace(/ +/g, " ") ===
      [
        ".text",
        "main:",
        "00401000 e8 03 00 00 00 call f",
        "00401005 c3 ret",
        "00401006 66 90 aligns the next",
        "f:",
        "00401008 b8 06 00 00 00 movl $6, %eax",
        "0040100d c3 ret",
        "0040100e 01 00 00 00",
        ".startup",
        "00401020 29 bytes calls main, and exits with what it returns",
      ].join("\n"),
    () => gnu.text,
  );
  const wrong = await program("nasm", "mov eax, 1\nadd eax\n")("listing");
  expect(
    "no machine code of a program with errors",
    wrong.status === "error" && wrong.stderr.startsWith("line 2: "),
    () => wrong,
  );
}

// Input and arguments.
/** Reads up to 100 bytes at a time and writes them, until there are none. */
const ECHO = nasm(
  "xor eax, eax\nxor edi, edi\nmov esi, line\nmov edx, 100\nsyscall\ntest rax, rax\njle done\nmov edx, eax\nmov eax, 1\nmov edi, 1\nsyscall\njmp _start\ndone:",
  "section .bss\nline: resb 100\n",
);
{
  const p = await program("nasm", ECHO, { stdin: "né\n\u{1F600}x" })("run");
  expect("the input's lines, then its end", p.stdout === "né\n\u{1F600}x\n", () => p);
  const field = await program("nasm", ECHO, { stdin: "field", host: asking })("run");
  expect(
    "text in the input field is read, and no more asked",
    field.stdout === "field\n",
    () => field,
  );
  const asked = await program("nasm", ECHO, { stdin: "", host: asking })("run");
  expect("an empty field asks the reader", asked.stdout === "typed\nlater\n", () => asked);
  const none = await program("nasm", ECHO)("run");
  expect("no input is an end", none.status === "ok" && none.stdout === "", () => none);
  // One byte at a time: what a read leaves of a line comes with the next.
  const bytes = await program("nasm", ECHO.replace("mov edx, 100", "mov edx, 1"), {
    stdin: "ab\nc",
  })("run");
  expect("a line in parts", bytes.stdout === "ab\nc\n", () => bytes);
  // Its registers are of a run with the same input, however many other programs ran since.
  const one = program(
    "nasm",
    nasm(
      "xor eax, eax\nxor edi, edi\nmov esi, b\nmov edx, 1\nsyscall\nmovzx ebx, byte [b]\nmov r12, [rsp]",
      "section .bss\nb: resb 1\n",
    ),
    { stdin: "k", argv: ["one", "two"] },
  );
  await one("run");
  await one("registers");
  for (let n = 0; n < 9; n++) await program("nasm", nasm("nop"))("run");
  await one("run");
  const late = await one("registers");
  const later = await one("registers");
  expect(
    "the input and the arguments of a program are kept",
    [late, later].every(
      (r) => r.tables[0]?.includes("rbx 0x6b 107") && r.tables[0].includes("r12 0x3 3"),
    ),
    () => ({ late, later }),
  );
  const args = await program(
    "nasm",
    nasm(
      "mov rsi, [rsp+16]\nmov edx, 6\nmov eax, 1\nmov edi, 1\nsyscall\nmov rsi, [rsp+8]\nmov edx, 8",
    ),
    { argv: ["né€"] },
  )("run");
  expect("an argument in UTF-8", args.stdout === "né€", () => args);
}

// The calls of Linux.
{
  const CALL = `%macro call 1-7 0, 0, 0, 0, 0, 0
mov eax, %1
mov rdi, %2
mov rsi, %3
mov rdx, %4
mov r10, %5
mov r8, %6
mov r9, %7
syscall
%endmacro
`;
  const of = program(
    "nasm",
    CALL +
      nasm(
        `call 1, 1, text, 2           ; cuts é
call 1, 2, text, 3
call 1, 1, text+2, 5
mov r12, rax
call 1, 9, text, 1
mov r13, rax                  ; -EBADF
call 1, 1, 0x700000, 1
mov r14, rax                  ; -EFAULT
call 2, name, 0x42, 0x1b6     ; open to read and write, make it
mov ebx, eax
call 1, rbx, text, 7
call 8, rbx, 2, 0             ; back to byte 2
call 0, rbx, back, 100
mov r15, rax
call 2, name2, 0, 0
mov rbp, rax                  ; -ENOENT
call 9, 0, 4096, 3, 0x22, -1  ; memory
mov dword [rax], "mmap"
mov rsi, rax
call 1, 1, rsi, 4
call 35, nap, 0
call 228, 1, back+8, 0        ; the time
call 12, 0
mov rsi, rax
lea rdi, [rsi+4096]
call 12, rdi
mov dword [rax-4], "brk"`,
        'section .data\ntext: db "né€", 10\nname: db "/tmp-file", 0\nname2: db "/none", 0\nnap: dq 0, 1000000\nsection .bss\nback: resb 100\n',
      ),
  );
  const run = await of("run");
  expect(
    "write: both streams, a character cut between two calls whole; memory; a sleep",
    run.status === "ok" && run.stdout === "né€\nmmap" && run.stderr === "né",
    () => run,
  );
  const x = new Map(
    ((await of("registers")).tables[0] ?? []).map((row) => {
      const [name, , value] = row.split(" ");
      return [name, value] as const;
    }),
  );
  const results = ["r12", "r13", "r14", "r15", "rbp"].map((r) => x.get(r));
  expect(
    "the counts, and Linux's errors: -EBADF, -EFAULT, -ENOENT; a file in memory",
    results.join() === "5,-9,-14,5,-2",
    () => results,
  );
  // The files of one run are not there in the next.
  const file = nasm(
    "mov eax, 2\nmov edi, name\nmov esi, 0xc2\nmov edx, 0x1b6\nsyscall\nmov rbx, rax",
    'section .rodata\nname: db "/only-once", 0\n',
  );
  const twice = [program("nasm", file), program("nasm", file)];
  for (const p of twice) await p("run");
  const [first, second] = [await twice[0]?.("registers"), await twice[1]?.("registers")];
  expect(
    "each run has files of its own",
    first?.tables[0]?.[1] === second?.tables[0]?.[1] &&
      /^rbx 0x\d+ \d+$/.test(first?.tables[0]?.find((r) => r.startsWith("rbx")) ?? ""),
    () => ({ first, second }),
  );
}

// Each way to stop: the status, what is said, and the line in `body`.
for (const [name, body, status, said, line] of [
  ["exit", "nop", "ok", "", undefined],
  [
    "exit with a status",
    "mov edi, 259\nmov eax, 231\nsyscall",
    "error",
    "The program exited with status 3.\n",
    undefined,
  ],
  ["int3", "nop\nint3", "ok", "Stopped at the breakpoint on line 4.\n", undefined],
  ["ret at the top", "ret", "error", "Nothing called this code", 0],
  ["a division by 0", "xor ecx, ecx\ndiv ecx", "error", "line 4: This division has no result", 1],
  [
    "a read of nothing",
    "xor ebx, ebx\nmov rax, [rbx+8]",
    "error",
    "line 4: This reads address 0x8, where",
    1,
  ],
  [
    "a write into the code",
    "mov [_start], eax",
    "error",
    "This writes to 0x401000, in `.text`, which can only be read",
    0,
  ],
  [
    "a jump to nothing",
    "xor eax, eax\njmp rax",
    "error",
    "This goes to address 0x0, where no code is",
    1,
  ],
  ["a jump to a number", "nop\njmp 8", "error", "This goes to address 0x8, where no code is", 1],
  [
    "a jump into data",
    "mov eax, rw\njmp rax",
    "error",
    "This goes to address 0x402000, in `.data`, where no code is",
    1,
  ],
  [
    "a function without an end",
    "nop\nf: push rax\ncall f",
    "error",
    "The stack is full: its 8 MiB are used up",
    undefined,
  ],
  [
    "an address that is not aligned",
    "movaps xmm0, [rw+1]",
    "error",
    "wants an address that is a multiple of 16",
    0,
  ],
  ["ud2", "ud2", "error", "`ud2` stops a program", 0],
  [
    "an instruction that is not here",
    "nop\naesenc xmm0, xmm1",
    "error",
    "The processor here does not have this instruction",
    1,
  ],
  ["MMX", "movd mm0, eax", "error", "The registers `mm0` to `mm7` do not work here", 0],
  ["an instruction of the operating system", "hlt", "error", "is for the operating system", 0],
  [
    "`lock` where it cannot be",
    "db 0xf0\nmov [rw], eax",
    "error",
    "`lock` goes only with",
    undefined,
  ],
  [
    "another rounding",
    "mov dword [rw], 0x3f80\nldmxcsr [rw]",
    "error",
    "Only the usual way (0x1f80) works here",
    1,
  ],
  ["a call of 32 bits", "mov eax, 1\nint 0x80", "error", "is the call of 32-bit programs", 1],
  [
    "a call that is not here",
    "mov eax, 57\nsyscall",
    "error",
    "line 4: Linux's system call `fork` (57) is not here",
    1,
  ],
  ["a call that is none", "mov eax, 9999\nsyscall", "error", "Linux has no system call 9999", 1],
  [
    "a call past the end",
    "jmp last",
    "error",
    "The program runs on after its last instruction",
    undefined,
  ],
  [
    "the flags of floating point",
    "nop\nstmxcsr [rw]",
    "ok",
    "line 4: The flags for what happened in floating point",
    1,
  ],
] as [string, string, string, string, number | undefined][]) {
  const text = nasm(body, "last: nop\nsection .data\nalign 16\nrw: times 4 dq 0\n");
  const of = program("nasm", text);
  const p = await of("run");
  const registers = await of("registers");
  expect(
    name,
    p.status === status &&
      (said === "" ? p.stderr === "" : p.stderr.includes(said)) &&
      (line === undefined || p.problems[0]?.range.start.line === FIRST + line) &&
      registers.status === status &&
      registers.tables.length > 0,
    () => ({ p, registers }),
  );
}
{
  const of = await program("nasm", "global _start\n_start: movx eax, 1\n")("run");
  expect(
    "an error of the text is said with its line",
    of.status === "error" && of.stderr.startsWith("line 2: ") && of.problems.length === 1,
    () => of,
  );
  const att = await program("gnu", ".globl _start\n_start: xorl %ecx, %ecx\ndivl %ecx\n")("run");
  expect(
    "a fault in the GNU syntax, with that syntax in the hint",
    att.stderr.startsWith("line 3: This division") && att.problems[0]?.range.start.line === 2,
    () => att,
  );
  const main = await program("gnu", ".globl main\nmain: movl $6, %eax\nret\n")("run");
  expect(
    "`main` returns the status",
    main.stderr === "The program exited with status 6.\n",
    () => main,
  );
}

// A page's hidden setup stands before the reader's code: the lines named are the reader's.
{
  const setup = "%macro say 1\nmov edi, %1\ndiv edi\n%endmacro\nglobal _start\n";
  const p = await program("nasm", `${setup}_start: nop\nsay 0\n`, { firstLine: 5 })("run");
  expect(
    "a fault in a macro of the page's setup",
    p.stderr.startsWith("line 3 of the page's setup: This division") &&
      p.problems[0]?.range.start.line === 2,
    () => p,
  );
  const hidden = await program("nasm", "global _start\n_start: xor ecx, ecx\ndiv ecx\nnop\n", {
    firstLine: 3,
  })("run");
  expect(
    "a hidden line is named as one",
    hidden.stderr.startsWith("line 3 of the page's setup: This division"),
    () => hidden,
  );
}

// A loop without an end stops by the package's own limit, and the registers stay.
{
  const of = program("nasm", nasm("inc rbx\njmp _start"));
  const p = await of("run");
  const registers = await of("registers");
  expect(
    "an endless loop ends after 20 seconds",
    p.status === "error" &&
      /^The program did not end: stopped after 20 seconds and [\d,]+ instructions, at line [34]\.\n$/.test(
        p.stderr,
      ) &&
      registers.tables[0]?.some((row) => /^rbx 0x[0-9a-f]{5,} \d{6,}$/.test(row)) === true,
    () => ({ p, registers }),
  );
  console.log(`     ${/[\d,]+ instructions/.exec(p.stderr)?.[0]}`);
}

// Two documents run at once, each on its own machine, and the worker hears the host meanwhile.
{
  let ended = false;
  const endless = program(
    "nasm",
    nasm("inc rbx\njmp _start"),
  )("run").then((p) => {
    ended = true;
    return p;
  });
  // One that waits for the reader, for ever, and one that crashes.
  const crash = await program("nasm", nasm("xor eax, eax\nmov [rax], eax"))("run");
  const loop = (letter: string) =>
    program(
      "nasm",
      nasm(
        `mov ecx, 20000000\nl: dec ecx\njnz l\nmov byte [b], '${letter}'\nmov eax, 1\nmov edi, 1\nmov esi, b\nmov edx, 1\nsyscall`,
        "section .bss\nb: resb 1\n",
      ),
    );
  const [a, b] = [loop("a"), loop("b")];
  const [first, second] = await Promise.all([a("run"), b("run")]);
  const [x, y] = [await a("memory"), await b("memory")];
  expect(
    "two programs run while a third has no end, after a fourth crashed",
    !ended &&
      crash.status === "error" &&
      first.stdout === "a" &&
      second.stdout === "b" &&
      /b 0x61 97$/.test(x.tables[0]?.[0] ?? "") &&
      /b 0x62 98$/.test(y.tables[0]?.[0] ?? ""),
    () => ({ ended, first, second, x, y }),
  );
  const third = await endless;
  expect("which ends by the limit", third.stderr.includes("after 20 seconds"), () => third);
}

// Stop: a program that computes, one that sleeps and one that prints end soon; the next runs.
for (const [name, body] of [
  ["computes", "jmp _start"],
  ["sleeps", "mov eax, 35\nmov edi, nap\nxor esi, esi\nsyscall"],
  ["prints", "mov eax, 1\nmov edi, 1\nmov esi, nap\nmov edx, 16\nsyscall\njmp _start"],
] as const) {
  const { program: made } = await tools.nasm.assembler.assemble(
    nasm(body, "section .data\nnap: dq 1000, 0\n"),
  );
  const stop = new AbortController();
  let stopped = 0;
  setTimeout(() => {
    stop.abort();
    stopped = performance.now();
  }, 200);
  const end = made
    ? await execute(await tools.nasm.machine(made), {
        read: async () => null,
        print: () => {},
        flush: () => {},
        signal: stop.signal,
      })
    : undefined;
  const took = performance.now() - stopped;
  expect(`Stop ends a program that ${name}`, end?.by === "stopped" && took < 2000, () => ({
    end,
    took,
  }));
}

// What does not assemble: what is said, at which text.
for (const [syntax, name, text, at, said] of [
  [
    "nasm",
    "a name that is none",
    "movx eax, 1",
    "movx",
    /^NASM has no instruction, directive or macro `movx`/,
  ],
  ["nasm", "a missing label", "nop\njmp nowhere", "nowhere", /`nowhere`/],
  ["nasm", "an operand of no such size", "movzx eax, [rax]", "movzx eax, [rax]", /size/],
  ["nasm", "two places in memory", "mov [rax], [rbx]", "mov [rax], [rbx]", /operands/],
  ["nasm", "a label twice", "a: nop\na: nop", "a", /`a`/],
  ["nasm", "too many repetitions", "times 1000000000 nop", undefined, /./],
  ["gnu", "a name that is none", "movx $1, %eax", "movx", /^`movx` is no instruction/],
  ["gnu", "Intel's operands in AT&T's syntax", "mov eax, 1", undefined, /\.intel_syntax noprefix/],
  ["gnu", "a missing label", "nop\njmp nowhere", undefined, /`nowhere`/],
  ["gnu", "in a macro", ".macro m x\nmovl \\x, %rax\n.endm\nm $1", "m $1", /./],
  ["gnu", "a repetition without an end", ".rept 1000000000\nnop\n.endr", undefined, /./],
] as [Syntax, string, string, string | undefined, RegExp][]) {
  const { problems, program: made } = await tools[syntax].assembler.assemble(text);
  const problem = problems.find((p) => p.severity === 1);
  const { start: from, end } = problem?.range ?? {
    start: { line: 0, character: 0 },
    end: undefined,
  };
  const marked = text.split("\n")[from.line]?.slice(from.character, end?.character) ?? "";
  expect(
    `said of ${name} (${syntax})`,
    !made && (at === undefined || marked === at) && said.test(problem?.message ?? ""),
    () => ({ marked, problems }),
  );
}

// A number as a target is an address, also in the GNU syntax.
{
  const { problems, program: made } = await tools.gnu.assembler.assemble(
    ".globl _start\n_start: jmp 0x401005\nmov $60, %eax\nxor %edi, %edi\nsyscall\n",
  );
  const at = made?.sections.find((s) => s.name === ".text")?.at ?? 0;
  const code = [...(made?.file.subarray(at, at + 5) ?? [])];
  expect("a jump to a number is one to that address", String(code) === "233,0,0,0,0", () => ({
    problems,
    code,
  }));
}

// A number with too few bits for it is no error, as for NASM and GNU's assembler, but a warning.
for (const [syntax, line, said] of [
  ["nasm", "mov al, 300", /number does not fit in a byte/],
  ["nasm", "mov al, ~5", undefined],
  ["nasm", "mov eax, [rax + 0x1ffffffff]", /distance in the address does not fit in a dword/],
  ["gnu", "movb $300, %al", /0x12c does not fit in 8 bits: the instruction gets 0x2c/],
  ["gnu", "addl $0x1ffffffff, %eax", /does not fit in 32 bits/],
  ["gnu", "movb $~5, %al", undefined],
  ["gnu", "movw $0xffff, %ax", undefined],
  ["gnu", "movq $0x100000005, %rax", undefined],
] as [Syntax, string, RegExp | undefined][]) {
  const text = syntax === "nasm" ? nasm(line) : `.globl main\nmain:\n${line}\n`;
  const { problems, program: made } = await tools[syntax].assembler.assemble(text);
  expect(
    `${line} ${said ? "warns" : "says nothing"}`,
    !!made &&
      (said ? problems.length === 1 && said.test(problems[0]?.message ?? "") : !problems.length),
    () => problems,
  );
}

// Text that grows without an end is an error soon, and never a program without its last part.
const nested = (first: string, last: string, body: string) =>
  `${`${first}\n`.repeat(30)}${body}\n${`${last}\n`.repeat(30)}`;
for (const [syntax, name, text] of [
  ["gnu", "repetitions in repetitions", nested(".rept 2", ".endr", "")],
  [
    "nasm",
    "repetitions in repetitions",
    `%assign i 0\n${nested("%rep 2", "%endrep", "%assign i i+1")}`,
  ],
  [
    "gnu",
    "a macro that uses itself twice",
    ".macro m n\n.if \\n\nm \\n-1\nm \\n-1\n.endif\n.endm\nm 18",
  ],
  ["gnu", "a text of 200 MB", `.rept 2000000\n#${"x".repeat(100)}\n.endr`],
] as [Syntax, string, string][]) {
  const from = performance.now();
  const { problems, program: made } = await tools[syntax].assembler.assemble(`${text}\nnop\n`);
  const took = performance.now() - from;
  expect(
    `${name} grow too large (${syntax})`,
    !made && /grows too large/.test(problems.at(-1)?.message ?? "") && took < 8000,
    () => ({ took, problems }),
  );
}

{
  const from = performance.now();
  const { program: made } = await tools.gnu.assembler.assemble(
    ".globl main\nmain: ret\n.rept 2000000000 # nothing\n.endr\n",
  );
  const took = performance.now() - from;
  expect("a repetition of nothing is nothing", !!made && took < 2000, () => took);
}

// Every instruction with a help is known to its assembler, and coloured as one.
for (const syntax of ["nasm", "gnu"] as const) {
  const names = [...INSTRUCTIONS.keys()];
  const unknown: string[] = [];
  for (let at = 0; at < names.length; at += 200) {
    const part = names.slice(at, at + 200);
    const { problems } = await tools[syntax].assembler.assemble(
      `${syntax === "gnu" ? ".intel_syntax noprefix" : "bits 64"}\n${part.map((name) => `${name} 1, 2, 3, 4, 5, 6, 7`).join("\n")}\n`,
    );
    for (const { message, range } of problems)
      if (/no instruction/.test(message) && !message.includes("`1`"))
        unknown.push(`${part[range.start.line - 1]}: ${message}`);
  }
  expect(`every instruction of the help is one (${syntax})`, unknown.length === 0, () => unknown);

  const file = syntax === "nasm" ? "nasm.tmLanguage.json" : "gas.tmLanguage.json";
  const grammar = JSON.parse(readFileSync(join(directories[syntax], file), "utf8")) as Grammar;
  const highlighter = new Highlighter([grammar]);
  const classes = (text: string, word: string) => {
    const at = text.indexOf(word);
    return highlighter
      .tokenize(grammar.name, text)
      .find((token) => token.from <= at && token.to >= at + word.length)?.classes;
  };
  const line =
    syntax === "nasm"
      ? 'name: mov rax, [rel text] ; "no" 1'
      : 'name: movq text(%rip), %rax # "no" 1';
  const colours = ["name", syntax === "nasm" ? "mov" : "movq", "rax", "text", "no"].map((word) =>
    String(classes(line, word)),
  );
  expect(
    `each kind of word has a colour of its own (${syntax})`,
    new Set(colours).size === 5,
    () => colours,
  );
  const plain = names.filter((name) => !classes(`        ${name} 1`, name));
  expect(`every instruction has a colour (${syntax})`, plain.length === 0, () => plain);
  const wrong = [
    ...names.map((name) => help(name, syntax)?.form.split(" ")[0] !== name && name),
    ...Object.keys(DIRECTIVES[syntax]).filter(
      (name) => !DIRECTIVES[syntax][name]?.[1].endsWith("."),
    ),
    ...["rax", "r8d", "ah", "sil", "xmm15", "ymm0", "st0"].filter((name) => !register(name)),
  ].filter(Boolean);
  expect(`and has its form, and words that end (${syntax})`, wrong.length === 0, () => wrong);
}

for (const worker of [workers.nasm, workers.gnu, asking]) worker.close();
// Emscripten's script sets it to NASM's status.
process.exitCode = 0;
if (failed > 0) {
  console.error(`${failed} failed`);
  process.exit(1);
}
