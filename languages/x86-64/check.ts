/**
 * Checks what the two x86-64 packages do beyond the conformance kit's questions,
 * under Node.js in the world the sandbox frame gives a worker. Run by the
 * `x86-64-behaviour` check:
 *
 *   node languages/x86-64/check.ts <x86-64> <x86-64-gas>
 *
 * The kit proves the workers answer; this proves what they answer: the five
 * outputs of one run, input and arguments, also of a stopped run, the calls of Linux, each way a program
 * stops, runs at the same time, what is said of a text that does not assemble, and that
 * the help and the grammars cover the instructions. Whether an instruction does
 * what it should is reference.ts's.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";
import { type Grammar, Highlighter } from "@paidia/core/highlight";
import { type Item, type Range, TRACE_KIND } from "@paidia/protocol";
import { stepMarks } from "../steps.ts";
import { stepText, type TraceData } from "../trace.ts";
import { execute } from "./execute.ts";
import { DIRECTIVES, help, INSTRUCTIONS, register } from "./instructions.ts";
import { open } from "./package.ts";
import type { Syntax } from "./program.ts";
import { watch } from "./steps.ts";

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
  /** What was printed and what the worker said, piece by piece. */
  pieces: string[];
  problems: { range: Range; severity: number; message: string }[];
  /** Each table's rows, joined by spaces. */
  tables: string[][];
  steps: string[];
  /** What points where after each step, and whose places the stack has. */
  marks: string[][];
  /** Whether there are more steps than these. */
  more: boolean;
  text: string;
  verdicts: { ok: boolean }[];
}
interface Given {
  stdin?: string;
  argv?: string[];
  tests?: string;
  firstLine?: number;
  /** The document, if it is one that is there already. */
  uri?: string;
  host?: Awaited<ReturnType<typeof start>>;
  /** Stops the program once it has printed. */
  stopped?: boolean;
}

let count = 0;
/** Opens a text and gives what produces its outputs, in the order of a run. */
function program(syntax: Syntax, text: string, given: Given = {}) {
  const { stdin, argv, tests, firstLine = 0, host = workers[syntax], stopped } = given;
  const uri = host.open(text, { uri: given.uri ?? `playground:///check/p${++count}` });
  return async (output: string): Promise<Produced> => {
    const stop = new AbortController();
    const { status, items } = await host.produce(
      {
        output,
        textDocument: { uri, text, firstLine },
        trigger: output === "listing" ? "change" : "run",
        ...(stdin === undefined || output !== "run" ? {} : { stdin }),
        ...(argv === undefined || output !== "run" ? {} : { argv }),
        ...(tests === undefined || output !== "check" ? {} : { tests }),
      },
      {
        timeoutMs: 60_000,
        ...(stopped && output === "run"
          ? { signal: stop.signal, onItems: () => stop.abort() }
          : {}),
      },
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
      pieces: of<{ text: string }>("text/x-ansi").map((d) => d.text),
      problems: of<Produced["problems"]>("application/vnd.playground.diagnostics+json").flat(),
      tables: of<{ rows: unknown[][] }>("application/vnd.playground.table+json").map((t) =>
        t.rows.map((row) => row.join(" ")),
      ),
      steps: of<TraceData>(TRACE_KIND).flatMap((t) => t.steps.map(stepText)),
      marks: of<TraceData>(TRACE_KIND).flatMap((t) => t.steps.map(stepMarks)),
      more: of<TraceData>(TRACE_KIND).some((t) => t.more === true),
      verdicts: of<Produced["verdicts"]>("application/vnd.playground.verdicts+json").flat(),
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

// The steps.
{
  const of = await program(
    "nasm",
    nasm(
      `mov edi, 3
call keep
lea rsi, [rel there]
mov [rsi+8], edx
cmp edx, 1
movsd xmm1, [rel half]
movsd [rsi], xmm1
fld qword [rel half]
mov ecx, 5000
rep stosw
jmp over
nop
over: movdqa xmm2, [rel ones]
paddd xmm2, xmm2
cvtdq2ps xmm2, xmm2
cvtps2dq xmm2, xmm2
vpbroadcastd ymm3, xmm2
vzeroupper`,
      `keep: push rdi
mov rdx, -2
pop rdi
lea rdi, [rel room]
ret
section .rodata
align 16
ones: dd 1, 2, 3, 4
half: dq 0.5
section .bss
there: resb 16
room: resw 5000
`,
    ),
  )("steps");
  const long = of.steps.findIndex((step) => step.startsWith("rep stosw | "));
  expect(
    "a step has its statement, what changed, what it printed, where it goes, and the end",
    of.steps.toSpliced(long, 1).join("\n") ===
      [
        "mov edi, 3 | rdi: 3, was 0",
        "call keep | rsp: 0x4ffffffffec8, was 0x4ffffffffed0 | 0x4ffffffffec8: 0x40100a (return to _start+10), new | Goes on at line 24.",
        "push rdi | rsp: 0x4ffffffffec0, was 0x4ffffffffec8 | 0x4ffffffffec0: 3 (from rdi), new",
        "mov rdx, -2 | rdx: -2 (0xfffffffffffffffe), was 0",
        "pop rdi | rsp: 0x4ffffffffec8, was 0x4ffffffffec0",
        "lea rdi, [rel room] | rdi: 0x403010 (room), was 3",
        "ret | rsp: 0x4ffffffffed0, was 0x4ffffffffec8 | Goes on at line 5.",
        "lea rsi, [rel there] | rsi: 0x403000 (there), was 0",
        "mov [rsi+8], edx | 0x403008 there+8: -2 (0xfffffffe), was 0",
        "cmp edx, 1 | flags: SF, was none",
        "movsd xmm1, [rel half] | xmm1: 0.5, was 0.0",
        "movsd [rsi], xmm1 | 0x403000 there: 0.5, was 0.0",
        "fld qword [rel half] | 0.5 (st0), new",
        "mov ecx, 5000 | rcx: 5000 (0x1388), was 0",
        "jmp over | Goes on at line 15.",
        "movdqa xmm2, [rel ones] | xmm2: 1 2 3 4, was 0 0 0 0",
        "paddd xmm2, xmm2 | xmm2: 2 4 6 8, was 1 2 3 4",
        "cvtdq2ps xmm2, xmm2 | xmm2: 2.0 4.0 6.0 8.0, was 2 4 6 8",
        "cvtps2dq xmm2, xmm2 | xmm2: 2 4 6 8, was 2.0 4.0 6.0 8.0",
        "vpbroadcastd ymm3, xmm2 | ymm3: 2 2 2 2 2 2 2 2, was 0 0 0 0 0 0 0 0",
        "vzeroupper | ymm3: 2 2 2 2 0 0 0 0, was 2 2 2 2 2 2 2 2",
        "mov eax, 60 | rax: 60, was 0",
        "xor edi, edi | rdi: 0, was 0x405720 | flags: ZF, was SF",
        "syscall | The program ends.",
      ].join("\n"),
    () => of,
  );
  expect(
    "one instruction is one step, also if the machine runs it in parts",
    /\| rcx: 0, was 5000 \| .* room\+9998: 0, was 0$/.test(of.steps[long] ?? ""),
    () => of.steps[long],
  );
  const { marks } = await program(
    "nasm",
    nasm(
      "call sum",
      `sum: push rbp
mov rbp, rsp
lea rsi, [rel numbers]
add rsi, 8
leave
ret
section .data
numbers: dd 3, 1, 4, 1
`,
    ),
  )("steps");
  expect(
    "a step says what points where, and whose places the stack has",
    marks[4]?.join("\n") ===
      [
        "rsp -> 0x4ffffffffec0",
        "rbp -> 0x4ffffffffec0",
        "rsi -> 0x402000 numbers[2]",
        "0x4ffffffffec0 is sum's",
      ].join("\n"),
    () => marks,
  );
  const macro = await program(
    "gnu",
    `.macro two r
incq \\r
incq \\r
.endm
.globl main
main: two %rbx
movq %rbx, -8(%rsp)
movl $7, %eax
ret
`,
  )("steps");
  expect(
    "the steps of a macro are told apart, and what calls `main` has none",
    macro.steps.join("\n") ===
      [
        "two %rbx (1/2) | rbx: 1, was 0 | flags: none, was ZF",
        "two %rbx (2/2) | rbx: 2, was 1",
        // Below the stack, where a function without a frame keeps it.
        "movq %rbx, -8(%rsp) | 0x4ffffffffec0: 2 (saved rbx), new",
        "movl $7, %eax | rax: 7, was 0",
        "ret | rsp: 0x4ffffffffed0, was 0x4ffffffffec8 | The program ended with exit status 7.\n",
      ].join("\n"),
    () => macro.steps,
  );
  const endless = await program("nasm", nasm("inc rax\njmp _start"))("steps");
  expect(
    "a program without an end has a thousand steps, and more",
    endless.steps.length === 1000 && endless.more && endless.status === "ok",
    () => [endless.steps.length, endless.more, endless.status],
  );
  const read = program(
    "nasm",
    nasm("sub rsp, 16\nmov rsi, rsp\nmov edx, 16\nsyscall\nmov eax, [rsp]"),
    { stdin: "ok\n" },
  );
  await read("run");
  const steps = (await read("steps")).steps;
  expect(
    "the steps read what the run was given",
    steps[4] === "mov eax, [rsp] | rax: 682863 (0xa6b6f), was 3",
    () => steps,
  );
  const asleep = nasm(
    "lea rdi, [rel time]\nmov eax, 35\nsyscall",
    "section .rodata\ntime: dq 60, 0\n",
  );
  const { program: made } = await tools.nasm.assembler.assemble(asleep);
  if (!made) throw new Error("not assembled");
  const stopped = await watch(
    { machine: await tools.nasm.machine(made), program: made, text: asleep, syntax: "nasm" },
    { read: async () => null, signal: AbortSignal.timeout(50) },
    String,
    0,
  );
  const [trace] = stopped.steps?.items(true, []) ?? [];
  expect(
    "steps that the reader stops in a sleep are those so far",
    stopped.outcome.by === "stopped" && (trace?.data as TraceData | undefined)?.steps.length === 2,
    () => stopped,
  );
}

// The outputs of one run.
{
  const of = program(
    "nasm",
    nasm(
      `mov rbx, -2
mov [rel there], rbx
mov byte [rel there+8], 'h'
mov byte [rel there+9], 'i'
push 7
pop rcx
movsd xmm1, [rel half]
movaps xmm2, [rel ones]
vaddps ymm3, ymm2, ymm2
fld qword [rel half]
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
  const memory = await program(
    "nasm",
    nasm(
      "fld qword [half]\nfst dword [r]\nfstp tword [r+16]\nfldpi\nfchs\nfstp tword [r+4090]\nfild dword [r]\nfbstp [r+32]",
      "section .data\nhalf: dq 1.5\nsection .bss\nalignb 4096\nr: resb 8192\n",
    ),
  )("memory");
  expect(
    "a number of 80 bits in the memory, as it is and as a double",
    memory.tables[0]?.map((row) => row.replace(/^0x\S+ /, "")).join() ===
      [
        "r 0x3fc00000 1069547520 ",
        "r+16 0x3fffc000000000000000  1.5",
        "r+32 0x00000000001069547520  ",
        "r+4090 0xc000c90fdaa22168c235  -3.141592653589793",
      ].join(),
    () => memory,
  );
}
{
  const p = await program(
    "nasm",
    nasm("push rax\nfldz\nfchs\nfld1\nfldz\nfdivp\nfldz\nfldz\nfdivp"),
  )("registers");
  expect(
    "the stack pointer where it moved, and numbers that JSON has not",
    p.tables[0]?.some((row) => /^rsp 0x[\da-f]{12} /.test(row)) === true &&
      p.tables[2]?.join() === "st0 NaN,st1 Infinity,st2 -0",
    () => p,
  );
  // The page has no value of an older text or of an older run.
  const uri = "playground:///check/changed";
  const ARGC = nasm(
    "mov rbx, [rsp]\nmov ecx, 1\ncmp ebx, 2\njb quick\nmov ecx, 60000000\nquick: dec ecx\njnz quick",
  );
  await program("nasm", nasm("mov ebx, 7"), { uri })("run");
  const changed = await program("nasm", ARGC, { uri })("registers");
  const older = program("nasm", ARGC, { uri, argv: ["slow"] })("run");
  const newer = program("nasm", ARGC, { uri })("run").then(() => "newer");
  const first = await Promise.race([older.then(() => "older"), newer]);
  await older;
  const after = await program("nasm", ARGC, { uri })("registers");
  expect(
    "the registers are those of the text as it is, and of the run that began last",
    first === "newer" && [changed, after].every((r) => r.tables[0]?.includes("rbx 0x1 1")),
    () => ({ first, changed, after }),
  );
  const large = await program(
    "nasm",
    nasm(
      "mov edi, much\nmov ecx, 5000000\nrep stosb\nmov qword [last], 42",
      "section .bss\nmuch: resb 5000000\nlast: resq 1\n",
    ),
  )("memory");
  expect(
    "the memory says which places it leaves out",
    /and \d+ more places/.test(large.text) && large.text.includes("more than 1,024 pages"),
    () => ({ ...large, tables: large.tables[0]?.length }),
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
  const local = await program("gnu", "1: nop\njmp 1b\n")("listing");
  expect(
    "a label that is a number keeps LLVM's name for it to itself",
    local.text.startsWith(".text\n00401000  90"),
    () => local.text,
  );
  const common = await tools.gnu.assembler.assemble(
    ".comm a, 8\n.comm b, 8\nmov $a, %eax\nmov $b, %ebx\n",
  );
  const places = common.program?.labels.map(([, at]) => at).sort((a, b) => a - b) ?? [];
  expect(
    "two places of `.comm` lie apart",
    places.length === 2 && Number(places[1]) - Number(places[0]) >= 8,
    () => common.program,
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
/** Reads one byte into `rbx`. */
const READS = "xor eax, eax\nxor edi, edi\nmov esi, b\nmov edx, 1\nsyscall\nmovzx ebx, byte [b]";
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
  const many = "a line\n".repeat(30_000);
  const whole = await program("nasm", ECHO, { stdin: many })("run");
  expect(
    "30,000 lines of input, each printed at once, are fewer pieces than the 20,000 a host takes",
    whole.status === "ok" && whole.pieces.length < 5000 && whole.stdout === many,
    () => [whole.status, whole.pieces.length, whole.stderr],
  );
  const none = await program("nasm", ECHO)("run");
  expect("no input is an end", none.status === "ok" && none.stdout === "", () => none);
  // One byte at a time: what a read leaves of a line comes with the next.
  const bytes = await program("nasm", ECHO.replace("mov edx, 100", "mov edx, 1"), {
    stdin: "ab\nc",
  })("run");
  expect("a line in parts", bytes.stdout === "ab\nc\n", () => bytes);
  // What a check leaves is not shown.
  for (const [syntax, text] of [
    ["nasm", nasm(READS, "section .bss\nb: resb 1\n")],
    [
      "gnu",
      `.globl _start\n.intel_syntax noprefix\n_start: ${READS.replace("mov esi, b", "lea rsi, b[rip]").replace("[b]", "ptr b[rip]")}${EXIT}.bss\nb: .skip 1\n`,
    ],
  ] as const) {
    const p = program(syntax, text, { stdin: "k", tests: "rbx = 0\n" });
    await p("run");
    const check = await p("check");
    const shown = await p("registers");
    expect(
      `a check between a run and its registers changes nothing (${syntax})`,
      check.verdicts.every(({ ok }) => ok) &&
        check.verdicts.length === 1 &&
        shown.tables[0]?.includes("rbx 0x6b 107") === true,
      () => ({ check, shown }),
    );
  }
  // Its registers are of a run with the same input, however many other programs ran since.
  const one = program("nasm", nasm(`${READS}\nmov r12, [rsp]`, "section .bss\nb: resb 1\n"), {
    stdin: "k",
    argv: ["one", "two"],
  });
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
  // It stops while it sleeps, after its input.
  const cut = program(
    "nasm",
    nasm(
      `mov rbx, [rsp]\nmov rsi, b\nmov edx, 8\nsyscall\nmov r12, rax\nmov eax, 1\nmov edi, 1\nsyscall\nmov eax, 35\nmov edi, nap\nxor esi, esi\nsyscall`,
      "section .bss\nb: resb 8\nsection .data\nnap: dq 0, 300000000\n",
    ),
    { stdin: "hey\n", argv: ["one", "two"], stopped: true },
  );
  const { name } = await cut("run").then(
    () => ({ name: "it ended" }),
    (error: Error) => error,
  );
  const [left, held] = [await cut("registers"), await cut("memory")];
  expect(
    "also of one that was stopped",
    name === "AbortError" &&
      left.tables[0]?.includes("rbx 0x3 3") === true &&
      left.tables[0].includes("r12 0x4 4") &&
      held.tables[0]?.includes('0x402010 b 68 65 79 0a "hey\\n"') === true,
    () => ({ name, left, held }),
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
  const errors = program(
    "nasm",
    CALL +
      nasm(
        `pushfq
pop rbx                       ; no flag of a result is set
mov r12, [rsp]                ; how many arguments
call 9, 0, 4096, 3, 2, -1     ; a file that is none: -EBADF
mov r13, rax
call 9, 0, 4096, 3, 0x22, -1, 5
mov r14, rax                  ; a place in a page: -EINVAL
call 1, 1, room, -1
mov r15, rax                  ; -EFAULT
call 228, 1, 8, 0
mov rbp, rax                  ; -EFAULT
call 318, room, 16, 0
mov [kept], rax               ; 16 bytes
mov rax, [room]
mov [kept+8], rax
call 2, name, 0x42, 0x1b6
mov [kept+16], rax
more: inc qword [kept+24]
call 1, [kept+16], room, 1 << 20
test rax, rax
jns more
mov [kept+32], rax            ; -ENOSPC
call 318, room, 16, 6
mov [kept+40], rax            ; -EINVAL
call 96, 0, 0
mov [kept+48], rax            ; 0`,
        'section .data\nname: db "/large", 0\nsection .bss\nkept: resq 7\nroom: resb 1 << 20\n',
      ),
    { argv: Array.from({ length: 64 }, () => "x") },
  );
  await errors("run");
  const said = await errors("registers");
  const wrote = await errors("memory");
  // A name, its bytes and its value; a place in the memory has its address first.
  const values = (rows: string[] | undefined) =>
    new Map(
      rows?.map((row) => {
        const [name, , value] = row.replace(/^0x\S+ /, "").split(" ");
        return [name, value];
      }),
    );
  const [register, place] = [values(said.tables[0]), values(wrote.tables[0])];
  expect(
    "the flags and the arguments at the start, more of Linux's errors",
    ["rbx", "r12", "r13", "r14", "r15", "rbp"].map((r) => register.get(r)).join() ===
      "514,65,-9,-22,-14,-14",
    () => said,
  );
  expect(
    "numbers by chance, and 64 MiB of files at most",
    place.get("kept") === "16" &&
      place.get("kept+8") !== "0" &&
      /^6[45]$/.test(place.get("kept+24") ?? "") &&
      place.get("kept+32") === "-28" &&
      place.get("kept+40") === "-22" &&
      place.get("kept+48") === "0",
    () => wrote,
  );
  const shared = await program(
    "nasm",
    CALL +
      nasm(
        "call 2, name, 0x42, 0x1b6\nmov ebx, eax\ncall 9, 0, 4096, 1, 1, rbx",
        'section .data\nname: db "/shared", 0\n',
      ),
  )("run");
  expect(
    "memory shared with a file is not here",
    shared.status === "error" && shared.stderr.includes("MAP_PRIVATE"),
    () => shared,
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

  // A program's own handler mends a fault, and the instruction runs again with the registers it had.
  // The numbers are those of a processor.
  const HANDLER = `
section .text
; opens the page of a fault, and lets the instruction run again
handler:
inc qword [faults]
cmp qword [faults], 1
jne .open
mov rax, [rdx+152]
mov [left], rax                 ; \`rcx\` where it stopped, and the flags
mov rax, [rdx+176]
and eax, 0x8d5
mov [flags], rax
.open: mov rdi, [rsi+16]
and rdi, -4096
mov eax, 10
mov esi, 4096
mov edx, 3
syscall
ret
restorer: mov eax, 15
syscall
section .data
act: dq handler, 0x04000004, restorer, 0
section .bss
alignb 4096
pages: resb 16 * 4096
faults: resq 1
left: resq 1
flags: resq 1
`;
  const registers = async (body: string) =>
    (await program("nasm", `default abs\n${CALL}${nasm(body, HANDLER)}`)("registers")).tables;
  const mended = await registers(
    `call 13, 11, act, 0, 8          ; the handler of SIGSEGV
call 10, pages+4*4096, 4096, 1  ; a page to read only, and others to use not at all
mov edi, pages
mov ecx, 30000
mov al, 1
cmp al, al
rep stosb                       ; more than runs at once
mov r12, rdi
sub r12, pages
mov edi, pages
mov ecx, 60000
repe scasb                      ; how many are 1
mov r13, rdi
sub r13, pages+1
call 10, pages+2*4096, 4096, 0
mov esi, pages+29999
mov edi, pages+28999
mov ecx, 29000
std
repe cmpsb                      ; downwards, all equal
cld
mov r14, rcx
push 1
push 2
push 3
call 10, pages+4096, 4096, 0
pop qword [pages+4096]
pop rbx                         ; 2, as \`rsp\` moved once
mov r15, [pages+4096]           ; 3
call 10, pages+8192, 4096, 0
vmovdqu ymm1, [pages]
vpaddb ymm1, ymm1, [pages+8176] ; its upper half is behind the end of a page
vpaddb ymm1, ymm1, ymm1
call 10, pages+8192, 4096, 1
mov rax, -1
mov [pages+8190], rax           ; over the end of a page
mov rsi, [faults]
mov rbp, [left]
mov r8, [flags]`,
  );
  const rows = [
    "rbx 0x2 2",
    "rbp 0x3530 13616",
    "rsi 0x5 5",
    "r8 0x44 68",
    "r12 0x7530 30000",
    "r13 0x7530 30000",
    "r14 0x0 0",
    "r15 0x3 3",
  ];
  expect(
    "a handler mends faults of long string instructions, `pop`, a vector and a write in two pages",
    rows.every((row) => mended[0]?.includes(row)) &&
      mended[2]?.[0]?.startsWith(`ymm1 ${Array(4).fill("04".repeat(8)).join(" ")} `) === true,
    () => mended,
  );
  const ends = await registers(
    `mov rax, 0x1122334455667788
mov [qword pages+4092], rax     ; each over the end of a page
mov rbx, [qword pages+4090]
mov rcx, -1
mov [pages+4100], rcx
movdqu xmm1, [pages+4100]
mov edi, pages+4090
maskmovdqu xmm1, xmm1           ; writes the first 8 bytes
mov r12, [pages+4098]`,
  );
  expect(
    "a number and a masked write over the end of a page",
    ["rbx 0x3344556677880000 3694171492931076096", "r12 0xffffffffffff1122 -61150"].every((row) =>
      ends[0]?.includes(row),
    ),
    () => ends,
  );
}

// Each way to stop: the status, what is said, and the line in `body`.
for (const [name, body, status, said, line] of [
  ["exit", "nop", "ok", "", undefined],
  [
    "exit with a status",
    "mov edi, 259\nmov eax, 231\nsyscall",
    "error",
    "The program ended with exit status 3.\n",
    undefined,
  ],
  ["int3", "nop\nint3", "ok", "Stopped at the breakpoint on line 4.\n", undefined],
  ["ret at the top", "ret", "error", "`ret` has no way back", 0],
  ["ret without its address", "call f\nf: pop rax\nret", "error", "the stack holds no call", 2],
  ["a division by 0", "xor ecx, ecx\ndiv ecx", "error", "line 4: This division has no result", 1],
  [
    "a read of nothing",
    "xor ebx, ebx\nmov rax, [rbx+8]",
    "error",
    "line 4: This reads address 0x8, where",
    1,
  ],
  [
    "a condition that is false, on nothing",
    "cmp eax, eax\ncmovne rax, [16]",
    "error",
    "This reads address 0x10, where",
    1,
  ],
  [
    "a write of 16 bytes to nothing",
    "movaps [16], xmm0",
    "error",
    "This writes to address 0x10,",
    0,
  ],
  [
    "a write into the code",
    "mov [_start], eax",
    "error",
    "This writes to 0x401000, in `.text`, which can only be read",
    0,
  ],
  [
    "a write to memory asked for to read",
    "mov eax, 9\nxor edi, edi\nmov esi, 4096\nmov edx, 1\nmov r10d, 0x22\nmov r8, -1\nsyscall\nmov [rax+1], al",
    "error",
    "This writes to 0x80000001, memory that can only be read",
    7,
  ],
  [
    "a jump to nothing",
    "xor eax, eax\njmp rax",
    "error",
    "This goes to address 0x0, where no code is",
    1,
  ],
  ["a jump into the stack", "push 0x90\njmp rsp", "error", "This goes to address 0x4ffff", 1],
  [
    "a jump to the last address",
    "mov rax, -1\njmp rax",
    "error",
    "This goes to address 0xffffffffffffffff, where no code is",
    1,
  ],
  ["a jump to a number", "nop\njmp 8", "error", "This goes to address 0x8, where no code is", 1],
  [
    "a jump into data",
    "mov eax, rw\njmp rax",
    "error",
    "This goes to address 0x402000, in `.data`, which is not for code",
    1,
  ],
  [
    "a function without an end",
    "nop\nf: push rax\ncall f",
    "error",
    "below the 8 MiB of the stack. Is the stack full",
    undefined,
  ],
  [
    "a frame that the stack has no place for",
    "sub rsp, (8 << 20) - 40000\nenter 65535, 0",
    "error",
    "below the 8 MiB of the stack. Is the stack full",
    1,
  ],
  [
    "an address that is not aligned",
    "mov [rw], eax\nmovaps xmm0, [rw+1]",
    "error",
    "This wants an address that is a multiple of 16, and gets 0x402001",
    1,
  ],
  [
    "one that no memory has",
    "mov rax, (1 << 63) + 8\nmovaps xmm0, [rax]",
    "error",
    "a multiple of 16, and gets 0x8000000000000008",
    1,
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
    "past the end of another section of code",
    "jmp other\nsection .other exec align=64\nother: nop\nsection .text",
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
      // The assembler's warnings stand before what the run says.
      (line === undefined || p.problems.at(-1)?.range.start.line === FIRST + line) &&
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
    main.stderr === "The program ended with exit status 6.\n",
    () => main,
  );
}

// A program without an instruction ends with a sentence, and leaves no machine to show.
for (const syntax of ["nasm", "gnu"] as const) {
  const comment = syntax === "nasm" ? "; nothing yet\n" : "# nothing yet\n";
  const section = syntax === "nasm" ? "section " : "";
  const texts = [
    "",
    comment,
    `${section}.text\n`,
    syntax === "nasm" ? "global _start\n_start:" : ".globl _start\n_start:",
    `${section}.data\n${syntax === "nasm" ? "db" : ".byte"} 1\n`,
  ];
  const ran: Produced[] = [];
  for (const text of texts) {
    const of = program(syntax, text);
    for (const output of ["run", "registers", "memory"]) ran.push(await of(output));
  }
  expect(
    `no instruction (${syntax})`,
    ran.every((p) => p.status === "ok" && p.stderr === "There is no instruction to start at.\n"),
    () => ran,
  );
}

// What the assembler warns of is said before the program's own output, and marked.
for (const [syntax, text, said] of [
  ["nasm", nasm("mov al, 300"), /^line 3: warning: The number does not fit in a byte/],
  [
    "gnu",
    ".globl _start\n_start:\nmovb $300, %al\nmovl $60, %eax\nxorl %edi, %edi\nsyscall\n",
    /^line 3: warning: 0x12c does not fit in 8 bits/,
  ],
] as [Syntax, string, RegExp][]) {
  const p = await program(syntax, text)("run");
  expect(
    `a warning goes with the run (${syntax})`,
    p.status === "ok" &&
      said.test(p.stderr) &&
      p.problems.map((q) => `${q.severity} ${q.range.start.line}`).join() === "2 2",
    () => p,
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
  const of = program(
    "nasm",
    `global _start\nsection .bss\nr: resq 1\nsection .text\n_start: mov ebx, 5\nmov [r], rbx\nown: ${EXIT}`,
    { firstLine: 6 },
  );
  const outputs = [await of("registers"), await of("memory")];
  const listing = await of("listing");
  expect(
    "the outputs say that the setup is a part of them, and the listing leaves it out",
    outputs.every((o) => o.text.includes("The page's setup is a part of this program")) &&
      listing.text.includes("\n.text\nown:\n") &&
      !listing.text.includes("ebx") &&
      listing.text.includes("What the page's setup made is not listed."),
    () => ({ outputs, listing }),
  );
}

/** Instructions and system calls that are the work of many: each fills 16 MiB, or takes 1. */
const MUCH = {
  "`rep stosb`": "mov edi, much\nmov ecx, 16 << 20\nrep stosb",
  "`mmap`":
    "mov eax, 9\nxor edi, edi\nmov esi, 1 << 20\nmov edx, 3\nmov r10d, 0x22\nmov r8, -1\nxor r9d, r9d\nsyscall",
  "`getrandom`": "mov eax, 318\nmov edi, much\nmov esi, 16 << 20\nxor edx, edx\nsyscall",
  "`pwrite`":
    "mov eax, 2\nmov edi, name\nmov esi, 0x42\nmov edx, 0x1b6\nsyscall\nmov edi, eax\nmov eax, 18\nmov esi, much\nmov edx, 16 << 20\nxor r10d, r10d\nsyscall\nmov eax, 3\nsyscall",
};
const MUCH_DATA = 'section .data\nname: db "/much", 0\nsection .bss\nmuch: resb 16 << 20\n';

// Two documents run at once, each on its own machine, and the worker hears the host meanwhile. A
// third has no end: it stops by the package's own limit, and the registers stay.
{
  let ended = false;
  const endless = program(
    "nasm",
    nasm(`nop\nagain: inc rbx\n${Object.values(MUCH).join("\n")}\njmp again`, MUCH_DATA),
  );
  const limited = endless("run").finally(() => {
    ended = true;
  });
  // One that crashes.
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
  const third = await limited;
  const registers = await endless("registers");
  expect(
    "which ends after 20 seconds",
    third.status === "error" &&
      /^The program did not end: stopped after 20 seconds and [\d,]+ instructions, at line \d+\.\n$/.test(
        third.stderr,
      ) &&
      registers.tables[0]?.some((row) => /^rbx 0x[1-9a-f]/.test(row)) === true,
    () => ({ third, registers }),
  );
}

// What the worker says of a run does not join a line that the program left open.
{
  const p = await program(
    "nasm",
    nasm(
      "mov eax, 1\nmov edi, 2\nmov esi, open\nmov edx, 4\nsyscall\nstmxcsr [rel open]\nxor ebx, ebx\ndiv ebx",
      'section .data\nopen: db "open"\n',
    ),
  )("run");
  expect(
    "what is said of a run stands apart from the program's text",
    p.pieces.length === 3 &&
      p.pieces[0] === "open" &&
      p.pieces[1]?.startsWith("line 8: The flags for") === true &&
      p.pieces[2]?.startsWith("line 10: This division") === true,
    () => p,
  );
}

// One that prints without an end stops before the host's own limit, which would end the worker.
{
  const of = program(
    "nasm",
    nasm(
      "mov eax, 1\nmov edi, 1\nmov esi, line\nmov edx, 14\nsyscall\ninc rbx\njmp _start",
      'section .data\nline: db "fourteen of it", 10\n',
    ),
  );
  const p = await of("run");
  const registers = await of("registers");
  const ran = /stopped after ([\d,]+) instructions/.exec(p.stderr)?.[1]?.replaceAll(",", "");
  expect(
    "a program that prints without an end is stopped, and its registers stay",
    p.status === "error" &&
      p.stderr.includes("The program printed more than the page takes") &&
      p.stdout.length > 16 << 20 &&
      registers.tables[1]?.[0]?.endsWith(` ${ran}`) === true,
    () => ({ stderr: p.stderr, stdout: p.stdout.length, registers }),
  );
  const { program: made } = await tools.nasm.assembler.assemble(
    nasm(
      "mov eax, 1\nmov edi, 1\nmov esi, page\nmov edx, 1 << 20\nsyscall\njmp _start",
      "section .bss\npage: resb 1 << 20\n",
    ),
  );
  const machine = made && (await tools.nasm.machine(made));
  machine?.run(performance.now() + 10_000);
  const size = machine?.printed().reduce((all, { bytes }) => all + bytes.length, 0) ?? 0;
  expect("and never holds much of it at once", size > 0 && size < 4 << 20, () => size);
}

/**
 * Does `act`, and says how many ms of the processor it took. The clock would count what else the
 * machine does.
 */
async function work<T>(act: () => T | Promise<T>): Promise<{ result: T; ms: number }> {
  const before = process.threadCpuUsage();
  const result = await act();
  const { user, system } = process.threadCpuUsage(before);
  return { result, ms: (user + system) / 1000 };
}

// The machine looks up often, also from work that is much for one instruction or one call.
for (const [name, body] of Object.entries(MUCH)) {
  const { program: made } = await tools.nasm.assembler.assemble(
    nasm(`${body}\njmp _start`, MUCH_DATA),
  );
  if (!made) throw new Error(`${name} does not assemble`);
  const machine = await tools.nasm.machine(made);
  let most = 0;
  for (let i = 0; i < 20; i++) most = Math.max(most, (await work(() => machine.run(0))).ms);
  expect(`${name} in a loop leaves turns to others`, most < 500, () => most);
}

// Stop ends a program, whatever it does, and another one runs beside it.
const quick = await tools.nasm.assembler.assemble(nasm("mov ecx, 1000000\nl: dec ecx\njnz l"));
for (const [name, body] of [
  ["computes", ""],
  ["sleeps", "mov eax, 35\nmov edi, nap\nxor esi, esi\nsyscall"],
  ["prints", "mov eax, 1\nmov edi, 1\nmov esi, nap\nmov edx, 16\nsyscall"],
  ...Object.entries(MUCH),
] as const) {
  const { program: made } = await tools.nasm.assembler.assemble(
    nasm(`${body}\njmp _start`, `section .data\nnap: dq 1000, 0\n${MUCH_DATA}`),
  );
  if (!made || !quick.program) throw new Error(`${name} does not assemble`);
  const stop = new AbortController();
  const io = { read: async () => null, print: () => {} };
  const end = execute(await tools.nasm.machine(made), { ...io, signal: stop.signal });
  const beside = await execute(await tools.nasm.machine(quick.program), {
    ...io,
    signal: new AbortController().signal,
  });
  stop.abort();
  const { by } = await end;
  expect(
    `a program runs beside one of ${name}, which Stop ends`,
    beside.by === "exit" && by === "stopped",
    () => ({ beside, by }),
  );
}

/** Begins a text of the GNU syntax with its operands in Intel's order. */
const INTEL = ".intel_syntax noprefix\n";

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
  ["gnu", "a name that is none", "movx $1, %eax", "movx", /has no instruction `movx`/],
  ["gnu", "Intel's operands in AT&T's syntax", "mov eax, 1", undefined, /\.intel_syntax noprefix/],
  ["gnu", "a missing label", "nop\njmp nowhere", undefined, /`nowhere`/],
  ["gnu", "in a macro", ".macro m x\nmovl \\x, %rax\n.endm\nm $1", "m $1", /./],
  ["gnu", "a repetition without an end", ".rept 1000000000\nnop\n.endr", undefined, /./],
  ["gnu", "in a repetition", ".rept 2\nnop\nbad\n.endr", "bad", /has no instruction `bad`/],
  ["gnu", "after an é", '.ascii "é"; bad', "bad", /has no instruction `bad`/],
  ["gnu", "a register as a count", "shl %ebx, %eax", "shl %ebx, %eax", /number or `%cl`/],
  ["gnu", "one in Intel's order", `${INTEL}ror rax, rbx`, "ror rax, rbx", /number or `cl`/],
  ["gnu", "a push of too much", "push $0x1ffffffff", undefined, /32 bits with its sign/],
  ["gnu", "another push of too much", "push $0x80000000", undefined, /32 bits with its sign/],
  [
    "gnu",
    "a length that is not known yet",
    `${INTEL}a: jne b\nnop\nb:\nsize = . - a\nmov edx, size`,
    undefined,
    /write `offset size`/,
  ],
  [
    "gnu",
    "two names in an address",
    `${INTEL}a:\nb: mov eax, [b-a]`,
    undefined,
    /at most one name/,
  ],
  ["gnu", "GCC's `flat:`", `${INTEL}a: mov edi, OFFSET FLAT:a`, undefined, /`offset` alone/],
  ["gnu", "two calls of the C library", "call puts@PLT\ncall exit@PLT", undefined, /`puts`/],
  ["gnu", "a number that is too large", ".float 1, 1e39", "1e39", /too large for `\.float`/],
  ["gnu", "an instruction of older modes", "push %eax", undefined, /of the older modes/],
  ["gnu", "a character of many", ".byte 'ab'", undefined, /hold one character/],
  ["gnu", "a condition without an end", "nop\n.if 1\nnop", ".if 1", /no `\.endif`/],
  ["gnu", "an end without a condition", ".endif", ".endif", /no `\.if`/],
  ["gnu", "a macro that uses itself", ".macro m\nm\n.endm\nm", "m", /levels deep/],
  ["gnu", "a push of 16 bits", "pushw $70000", undefined, /`0x11170` does not fit in 16 bits/],
  ["nasm", "data too small for an address", "nop\na: dw a", "a", /does not fit/],
  ["nasm", "other line numbers", "%line 70 other.asm\nbad 1", "bad", /`bad`/],
  ["nasm", "a text that would hold itself", '%include "main.asm"', undefined, /no file/],
  [
    "nasm",
    "a place that is too large",
    "section .bss\na: resb 1 << 40",
    undefined,
    /0 bytes to 64/,
  ],
  ["nasm", "a place below nothing", "section .bss\na: resb -1", undefined, /0 bytes to 64/],
  [
    "nasm",
    "a repetition that is too large",
    "section .data\ndb 1 << 32 dup (0)",
    undefined,
    /0 bytes to 64/,
  ],
  ["nasm", "a repetition past 32 bits", "times 1 << 32 nop", undefined, /more than 1,000,000/],
  [
    "nasm",
    "a warning a million times",
    "section .bss\ndb 1000000 dup (0)",
    undefined,
    /10,000 messages/,
  ],
  [
    "nasm",
    "places of 4 GiB",
    "section .bss\n%rep 4\nresb 1 << 30\n%endrep",
    undefined,
    /too large/,
  ],
  ["nasm", "a table for a near name", "a: call a wrt ..plt", undefined, /of the same section/],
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
  ["gnu", "andl $0xfffffff0, %esp", undefined],
  ["gnu", "orw $0xffff, %ax", undefined],
  ["gnu", ".quad 1 << 64", /0 to 63 bits/],
  ["gnu", ".fill 2, 8, -1", /4 bytes/],
  // GNU's assembler makes two arguments of each, and LLVM's one.
  ["gnu", ".irp x, 1 -2\n.byte \\x\n.endr", /not for GNU's/],
  ["gnu", ".macro m a, b=0\n.byte \\a, \\b\n.endm\nm 5 -1", /not for GNU's/],
  ["gnu", ".macro m a, b=0\n.byte \\a, \\b\n.endm\nm (5 - 1), -1", undefined],
] as [Syntax, string, RegExp | undefined][]) {
  const text = syntax === "nasm" ? nasm(line) : `.globl main\nmain:\n${line}\n`;
  const { problems, program: made } = await tools[syntax].assembler.assemble(text);
  expect(
    `${line.replaceAll("\n", "; ")} ${said ? "warns" : "says nothing"}`,
    !!made &&
      (said ? problems.length === 1 && said.test(problems[0]?.message ?? "") : !problems.length),
    () => problems,
  );
}

// The usual first program with its data first: the length is a number, and no address.
{
  const bytes = async (text: string) => {
    const { program: made } = await tools.gnu.assembler.assemble(text);
    const { at = 0, size = 0 } = made?.sections.find((s) => s.name === ".text") ?? {};
    return String(made?.file.subarray(at, at + size));
  };
  const DATA = `.globl _start\n.data\nmsg: .ascii "Hello\\n"\nlen = . - msg\n.text\n_start:\n`;
  const seen = new Set<string>();
  for (const [name, text] of [
    [
      "AT&T's",
      `${DATA}mov $1, %eax\nmov $1, %edi\nmov $msg, %rsi\nmov $len, %edx\nsyscall\nmov $60, %eax\nxor %edi, %edi\nsyscall\n`,
    ],
    [
      "Intel's",
      `${INTEL}${DATA}mov eax, 1\nmov edi, 1\nmov rsi, offset msg\nmov edx, len\nsyscall${EXIT}`,
    ],
  ] as const) {
    const p = await program("gnu", text)("run");
    seen.add(await bytes(text));
    expect(
      `the first program, its data first, in ${name} order`,
      p.stdout === "Hello\n" && p.stderr === "",
      () => p,
    );
  }
  const n = await program(
    "nasm",
    `global _start\nsection .data\nmsg: db "Hello", 10\nlen: equ $ - msg\nsection .text\n_start: mov eax, 1\nmov edi, 1\nmov rsi, msg\nmov edx, len\nsyscall${EXIT}section .bss\nlast: resb 0\n`,
  )("run");
  expect("and in NASM's syntax", n.stdout === "Hello\n" && n.stderr === "", () => n);
  expect("with the same bytes in both orders", seen.size === 1, () => [...seen]);
  const forms = await program(
    "gnu",
    `${INTEL}${DATA}mov r12, len*2\nmov ebx, len+1\nmov r13, -len\nlea rsi, msg\ncmp byte ptr [rsi+len-1], 10\nsete r14b\n${EXIT}`,
  )("registers");
  expect(
    "a length in a sum",
    ["rbx 0x7 7", "r12 0xc 12", "r14 0x1 1"].every((row) => forms.tables[0]?.includes(row)) &&
      forms.tables[0]?.some((row) => /^r13 .* -6$/.test(row)) === true,
    () => forms,
  );
  for (const [syntax, text] of [
    ["nasm", "section .text\n_start: nop\n"],
    ["gnu", "_start: nop\n"],
  ] as [Syntax, string][]) {
    const { problems } = await tools[syntax].assembler.assemble(text);
    expect(
      `a start that the linker does not find elsewhere (${syntax})`,
      problems.length === 1 &&
        problems[0]?.severity === 2 &&
        /does not find `_start`/.test(problems[0].message),
      () => problems,
    );
  }
}

// Text that grows without an end is an error soon, and never a program without its last part.
const nested = (first: string, last: string, body: string) =>
  `${`${first}\n`.repeat(30)}${body}\n${`${last}\n`.repeat(30)}`;
for (const [syntax, name, text, large = /grows too large/] of [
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
  ["nasm", "empty repetitions", `%rep 100000\n%rep 100000\n%endrep\n%endrep`],
  [
    "gnu",
    "names of names",
    `.set x0, y\n${Array.from({ length: 40 }, (_, i) => `.set x${i + 1}, x${i}+x${i}\n`).join("")}.set y, 1`,
    /too many names/,
  ],
  ["gnu", "digits", `.irpc x,${"1".repeat(50_000)}\n.byte \\x\n.endr`, /1000 digits/],
] as [Syntax, string, string, RegExp?][]) {
  const {
    result: { problems, program: made },
    ms,
  } = await work(() => tools[syntax].assembler.assemble(`${text}\nnop\n`));
  expect(
    `${name} grow too large (${syntax})`,
    !made && large.test(problems.at(-1)?.message ?? "") && ms < 8000,
    () => ({ ms, problems }),
  );
}

{
  const { result, ms } = await work(() =>
    tools.gnu.assembler.assemble(".globl main\nmain: ret\n.rept 2000000000 # nothing\n.endr\n"),
  );
  expect("a repetition of nothing is nothing", !!result.program && ms < 2000, () => ms);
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

expect(
  "an address in the help is in the syntax of the text",
  /`8\(%rdi,%rsi,4\)`/.test(help("leaq", "gnu")?.summary ?? "") &&
    /`\[rdi \+ rsi\*4 \+ 8\]`/.test(help("lea", "gnu", false)?.summary ?? "") &&
    /`name\(%rip\)`/.test(register("rip", true) ?? "") &&
    /`\[rip \+ name\]`/.test(register("rip") ?? ""),
  () => [help("leaq", "gnu"), help("lea", "gnu", false), register("rip", true)],
);
expect(
  "`movq` in GNU's syntax is the move of 8 bytes too",
  /or a number/.test(help("movq", "gnu")?.summary ?? "") &&
    /^movq b, a$/.test(help("movq", "gnu")?.form ?? "") &&
    /general register/.test(help("movq", "nasm")?.summary ?? ""),
  () => [help("movq", "gnu"), help("movq", "nasm")],
);

for (const worker of [workers.nasm, workers.gnu, asking]) worker.close();
if (failed > 0) console.error(`${failed} failed`);
// The port in ./execute.ts would keep Node.js waiting.
process.exit(failed > 0 ? 1 : 0);
