/**
 * Compares the machine with a processor, and the two assemblers with each other:
 *
 *   node languages/x86-64/reference.ts <x86-64> <x86-64-gas> <insns.dat> [--write]
 *
 * - Every instruction that the machine runs, in the forms of NASM's own table
 *   (insns.dat), each from 24 states full of values at the edges
 *   (reference-program.ts): the registers, the flags that are defined, the memory
 *   and the signal afterwards. reference.txt has a hash per instruction of what a
 *   processor gave.
 * - The same instructions on places in memory that are not aligned, on one that can only be
 *   read, and on the last bytes there are, each from one state: whether there is a signal.
 * - Instructions that the machine lacks: an error, never another result.
 * - The bytes of each case by NASM and by LLVM.
 *
 * `--write` makes reference.txt again. The program that is compared is one for
 * Linux: it runs on the processor at hand, which must have AVX2, FMA and BMI2.
 * What differs from the machine then is printed.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { open } from "./package.ts";
import type { Assembled, Program } from "./program.ts";
import {
  type Case,
  FLAGS_AT,
  integerCases,
  program as programOf,
  STATE,
  table,
  VECTORS_AT,
} from "./reference-program.ts";

const [nasmPackage, gnuPackage, insns, write] = process.argv.slice(2);
if (!nasmPackage || !gnuPackage || !insns)
  throw new Error("usage: reference.ts <x86-64> <x86-64-gas> <insns.dat> [--write]");
const nasm = open(nasmPackage);
const gnu = open(gnuPackage);
const FILE = join(import.meta.dirname, "reference.txt");
/** The states each case starts from. */
const COUNT = 24;

const failures: string[] = [];

/** The instructions of a case. */
const nameOf = ({ text, name }: Case) =>
  name ??
  [...new Set(text.split("\n").map((l) => /^(?:(?:rep\w*|lock) )?\S+/.exec(l)?.[0]))].join("+");

/** Approximations: a processor's may be another than the machine's, which are nearer. */
const APPROXIMATE = /^v?r(cp|sqrt)[ps]s$/;
/** Which of two values that are no numbers these pass on is the processor's choice. */
const ANY_NAN = /^v?dpps$/;
/** The last digit of these is the processor's own. */
const TRANSCENDENTAL = /^(f2xm1|fcos|fpatan|fptan|fsin|fsincos|fyl2x|fyl2xp1)$/;

/** The part of a state that the instruction defines. */
function defined(state: Buffer, one: Case): Buffer {
  // After a signal, the registers may be those of before or after.
  if (state[0] !== 0) return state.subarray(0, 1);
  const kept = Buffer.from(state);
  kept.writeUInt32LE(kept.readUInt32LE(FLAGS_AT) & ~one.undefined, FLAGS_AT);
  if (ANY_NAN.test(nameOf(one)))
    for (let at = VECTORS_AT; at < VECTORS_AT + 256; at += 4)
      if (Number.isNaN(kept.readFloatLE(at))) kept.writeUInt32LE(0x7fc00000, at);
  return kept;
}

/** The program of `cases`, without those that NASM's table has and NASM refuses. */
async function assemble(cases: Case[], count: number, unit: Case["unit"]) {
  for (;;) {
    const text = programOf(cases, count, unit);
    const { problems, program } = await nasm.assembler.assemble(text);
    if (program) return { cases, program };
    const lines = text.split("\n");
    const wrong = new Set(
      problems
        .filter((p) => p.severity === 1 && lines[p.range.start.line] !== undefined)
        .map((p) => {
          const label = lines
            .slice(0, p.range.start.line + 1)
            .findLast((line) => /^c\d+:/.test(line));
          return Number(/\d+/.exec(label ?? "")?.[0] ?? Number.NaN);
        }),
    );
    if (wrong.has(Number.NaN) || wrong.size === 0)
      throw new Error(`${unit}: ${problems[0]?.message}`);
    cases = cases.filter((_, i) => !wrong.has(i));
  }
}

/** What the machine prints of the program. */
async function onMachine(program: Program): Promise<Buffer> {
  const machine = await nasm.machine(program);
  const parts: Uint8Array[] = [];
  for (;;) {
    const end = machine.run(performance.now() + 1000);
    parts.push(...machine.printed().map((p) => p.bytes));
    if (!end) continue;
    if (typeof end !== "object" || !("by" in end) || end.by !== "exit" || end.status !== 0)
      throw new Error(`the program ended by ${JSON.stringify(end)}`);
    return Buffer.concat(parts);
  }
}

/** What the processor at hand prints of it. */
function onProcessor(program: Program): Buffer {
  const directory = mkdtempSync(join(tmpdir(), "x86-64-"));
  try {
    const file = join(directory, "program");
    writeFileSync(file, program.file, { mode: 0o755 });
    const { status, signal, stdout } = spawnSync(file, { maxBuffer: 2 ** 30 });
    if (status !== 0) throw new Error(`the program ended with ${signal ?? status}`);
    return stdout;
  } finally {
    rmSync(directory, { recursive: true });
  }
}

/** A hash per instruction of all its states; those of `other` count where they are near enough. */
function hashes(states: Buffer, cases: Case[], count: number, other?: Buffer): Map<string, string> {
  if (states.length !== cases.length * count * STATE)
    throw new Error(`${states.length / STATE} states of ${cases.length * count}`);
  const all = new Map<string, ReturnType<typeof createHash>>();
  cases.forEach((one, i) => {
    const name = nameOf(one);
    const hash = all.get(name) ?? createHash("sha256");
    all.set(name, hash);
    for (let state = i * count; state < (i + 1) * count; state++) {
      const bytes = Buffer.from(states.subarray(state * STATE, (state + 1) * STATE));
      if (other && APPROXIMATE.test(name))
        for (let at = VECTORS_AT + state * STATE; at < (state + 1) * STATE - 224; at += 4) {
          const [here, there] = [states.readFloatLE(at), other.readFloatLE(at)];
          if (Math.abs(here / there - 1) < 2 * 1.5 * 2 ** -12)
            other.copy(bytes, at - state * STATE, at, at + 4);
        }
      hash.update(defined(bytes, one));
    }
  });
  return new Map([...all].map(([name, hash]) => [name, hash.digest("hex").slice(0, 12)]));
}

const seen = new Set<string>();
const all = [...integerCases(), ...table(readFileSync(insns, "utf8"))].filter(
  (one) => !seen.has(one.text) && seen.add(one.text) && !TRANSCENDENTAL.test(nameOf(one)),
);

/** Those the machine has not: MMX, whose registers it keeps in the wrong place, and these. */
const LACKING = [
  ...["aesenc xmm1, xmm2", "aesdeclast xmm1, xmm2", "aeskeygenassist xmm1, xmm2, 1"],
  ...["vaesenc xmm1, xmm2, xmm3", "sha1rnds4 xmm1, xmm2, 1", "sha256msg1 xmm1, xmm2"],
  ...[
    "gf2p8mulb xmm1, xmm2",
    "vaddps zmm1, zmm2, zmm3",
    "kmovw k1, eax",
    "vpdpbusd ymm1, ymm2, ymm3",
  ],
  ...["xbegin $+6", "movntss [buf], xmm1", "extrq xmm1, xmm2", "umwait eax", "serialize"],
  ...[
    "fxsave [buf]",
    "fxrstor [buf]",
    "xsave [buf]",
    "xrstor [buf]",
    "xsaveopt [buf]",
    "clwb [buf]",
  ],
  ...[
    "movdir64b rax, [buf]",
    "in al, dx",
    "cli",
    "hlt",
    "wrmsr",
    "rdpmc",
    "swapgs",
    "lock mov [buf], eax",
  ],
];

const reference = write
  ? new Map<string, string>()
  : new Map(
      readFileSync(FILE, "utf8")
        .trim()
        .split("\n")
        .map((line): [string, string] => [line.slice(13), line.slice(0, 12)]),
    );

/** The cases that both assemblers have. */
const assembled: Case[] = [];
const found = new Map<string, string>();
const UNITS = ["int", "vec", "fpu"] as const;
for (const unit of UNITS) {
  const own = all.filter((one) => one.unit === unit && !/^v?aes/.test(one.text));
  const { cases, program } = await assemble(own, COUNT, unit);
  assembled.push(...cases);
  const machine = await onMachine(program);
  const here = hashes(machine, cases, COUNT);
  const right = write ? hashes(onProcessor(program), cases, COUNT, machine) : here;
  for (const [name, hash] of right) {
    const key = `${unit} ${name}`;
    found.set(key, hash);
    if (hash !== (write ? here.get(name) : reference.get(key)))
      failures.push(`${key}: the machine's results are not the processor's`);
  }
  console.log(`${unit}: ${cases.length} forms of ${right.size} instructions`);
}

const BYTES = { byte: 1, word: 2, dword: 4, qword: 8, tword: 10, oword: 16, yword: 32 };
/** Other places for `buf`. */
const PLACES: Record<string, (text: string) => string> = {
  "at+8": (text) => text.replace(/\bbuf\b/g, "buf+8"),
  "at+16": (text) => text.replace(/\bbuf\b/g, "buf+16"),
  fixed: (text) => text.replace(/\bbuf\b/g, "fixed"),
  edge: (text) =>
    text.replace(
      /\b(byte|word|dword|qword|tword|oword|yword) \[buf[^\]]*\]/g,
      (_, size: keyof typeof BYTES) => `${size} [edge-${BYTES[size]}]`,
    ),
};
for (const [kind, move] of Object.entries(PLACES))
  for (const unit of UNITS) {
    const moved = assembled
      .filter((one) => one.unit === unit && move(one.text) !== one.text)
      .map((one) => ({ ...one, text: move(one.text) }));
    const { cases, program } = await assemble(moved, 1, unit);
    const machine = await onMachine(program);
    const right = write ? onProcessor(program) : machine;
    const here = hashes(machine, cases, 1);
    // Only the instructions that have a signal here are kept.
    const names = new Set(cases.filter((_, i) => right[i * STATE] !== 0).map(nameOf));
    for (const [name, hash] of hashes(right, cases, 1, machine)) {
      const key = `${kind} ${unit} ${name}`;
      if (names.has(name)) found.set(key, hash);
      if (hash !== (write ? here.get(name) : (reference.get(key) ?? (names.has(name) ? "" : hash))))
        failures.push(`${key}: the machine's results are not the processor's`);
    }
    console.log(
      `${kind}, ${unit}: ${cases.length} forms, ${names.size} instructions with a signal`,
    );
  }
if (write) {
  const lines = [...found]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, hash]) => `${hash} ${key}`);
  writeFileSync(FILE, `${lines.join("\n")}\n`);
} else
  for (const key of reference.keys())
    if (!found.has(key)) failures.push(`${key}: in reference.txt, but not compared`);

const mmx = new Map(all.filter((one) => one.unit === "mmx").map((one) => [nameOf(one), one.text]));
let refused = 0;
for (const text of [...LACKING, ...mmx.values()]) {
  const { program } = await nasm.assembler.assemble(
    `global _start\nsection .text\n_start: mov eax, 1\nlast: ${text}\nmov eax, 60\nsyscall\nsection .data\nbuf: times 10 dq 0\n`,
  );
  // NASM's table has some that NASM does not assemble.
  if (!program) continue;
  const machine = await nasm.machine(program);
  const end = machine.run(performance.now() + 10000);
  const last = program.labels.find(([name]) => name === "last")?.[1];
  const at =
    typeof end === "object" && "by" in end && /^(fault|mmx)$/.test(end.by) && "at" in end && end.at;
  if (at !== last) failures.push(`${text}: no error, but ${JSON.stringify(end)}`);
  else refused++;
}
console.log(`${refused} instructions that the machine lacks are errors`);

/** A case in Intel's operands as GNU's syntax writes them. */
const inGnu = (text: string) =>
  text
    .replace(/\boword \[/g, "xmmword ptr [")
    .replace(/\byword \[/g, "ymmword ptr [")
    .replace(/\btword \[/g, "tbyte ptr [")
    .replace(/\b(byte|word|dword|qword) \[/g, "$1 ptr [")
    .replace(/\bst(\d)/g, "st($1)");
/** Those of which the two choose another form of the same length or a longer number. */
const OTHER_FORM = /^(mov|crc32|movmskp[sd]|extractps) rbx, /;
/** Where NASM takes a place of 8 bytes for one of 4, or a register of another size. */
const NASM_ONLY =
  /^(vcmp\w+ss .*qword|v?pinsr[bw] |v?pextrd rbx|mov .*\[qword|f(cmov|xch|free|u?comp? ))/;

{
  const cases = [
    ...new Set(assembled.map(({ text }) => text).filter((text) => !/[\n$]|\bto\b/.test(text))),
  ];
  const labelled = (texts: string[]) => texts.map((text, i) => `c${i}: ${text}`).join("\n");
  const inNasm = await nasm.assembler.assemble(
    `global _start\nsection .text\n_start:\n${labelled(cases)}\nc${cases.length}: nop\nsection .data\nbuf: times 10 dq 0\n`,
  );
  let texts = cases.map(inGnu);
  let given: Assembled;
  do {
    given = await gnu.assembler.assemble(
      `.intel_syntax noprefix\n.globl _start\n_start:\n${labelled(texts)}\nc${cases.length}: nop\n.data\nbuf: .zero 80\n`,
    );
    const wrong = new Map(
      given.problems.filter((p) => p.severity === 1).map((p) => [p.range.start.line - 3, p]),
    );
    if (!given.program && wrong.size === 0)
      throw new Error("LLVM gives neither a program nor a reason");
    // Some names are NASM's alone, such as `vfmadd123ps`.
    for (const [i, { message }] of wrong)
      if (!NASM_ONLY.test(cases[i] ?? "") && !/has no instruction/.test(message))
        failures.push(`${cases[i]}: LLVM says ${message}`);
    texts = texts.map((text, i) => (wrong.has(i) ? "nop" : text));
  } while (!given.program);
  const bytes = ({ program }: Assembled) => {
    const labels = new Map(program?.labels.map(([name, at]) => [name, at]));
    const code = program?.sections.find((section) => section.code);
    return (i: number) => {
      const [from = 0, to = 0] = [labels.get(`c${i}`), labels.get(`c${i + 1}`)];
      const offset = (code?.at ?? 0) - (code?.start ?? 0);
      return Buffer.from(program?.file.subarray(offset + from, offset + to) ?? []).toString("hex");
    };
  };
  const [one, other] = [bytes(inNasm), bytes(given)];
  let [same, equal] = [0, 0];
  cases.forEach((text, i) => {
    if (texts[i] === "nop") return;
    if (one(i) !== "" && one(i) === other(i)) same++;
    else if (OTHER_FORM.test(text)) equal++;
    else failures.push(`${text}: ${one(i)} by NASM, ${other(i)} by LLVM`);
  });
  console.log(
    `${same} forms have the same bytes by NASM and by LLVM, ${equal} other bytes that mean the same`,
  );
}

// Emscripten's script sets it to NASM's status.
process.exitCode = 0;
if (failures.length > 0) {
  console.error(failures.slice(0, 100).join("\n"));
  console.error(`${failures.length} failures`);
  process.exit(1);
}
