/**
 * Compares the assembler and the simulator with others that do the same. Run by
 * the `arm64-reference` check:
 *
 *   node languages/arm64/reference.ts <package-dir>
 *
 * reference.jsonl holds what LLVM's own `llvm-mc` and `ld.lld` and the emulator
 * Unicorn gave, made once by reference.py; its first line says by which versions.
 * It has three parts:
 *
 * - programs: their bytes, and the registers, the flags and the memory at `hlt`;
 * - statements that must be refused, each at its line;
 * - two words of every form of forms.ts, each run once from one of eight states.
 *
 * With another file of reference.py's after the directory, it prints the forms
 * in it that differ nowhere: the list that forms.ts holds.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInThisContext } from "node:vm";
import type { SimTool } from "./asim.ts";
import { Assembler } from "./assembler.ts";
import { FORMS } from "./forms.ts";
import { machineOn } from "./machine.ts";

/** A program: `image` and `after` (if it changed) in hexadecimal, `sp` as its distance from the start. */
interface Run {
  text: string;
  image: string;
  after: string | null;
  stop: number;
  x: Record<string, string>;
  sp: number;
  nzcv: number;
}
interface States {
  memory: string;
  pc: number;
  states: { x: string[]; sp: number; nzcv: number }[];
}
/** What one word changes from a state: registers by number, bytes by address. */
interface Word {
  form: string;
  is: string;
  word: number;
  state: number;
  x: Record<string, string>;
  sp: number;
  nzcv: number;
  pc: string;
  bytes: Record<string, number>;
}
type Entry = { source: string } | Run | { text: string; refused: 1 } | States | Word;

const [dir, all] = process.argv.slice(2);
if (!dir) throw new Error("usage: reference.ts <package-dir> [<all.jsonl>]");
const assembler = new Assembler(new WebAssembly.Module(readFileSync(join(dir, "assembler.wasm"))));
const asim = readFileSync(join(dir, "asim.js"), "utf8");
const Machine = machineOn(runInThisContext(`${asim}\nSimTool`) as SimTool);

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const failed: unknown[] = [];
const counts = { programs: 0, refused: 0, words: 0 };
/** Notes what differs of `found` from `expected`, key by key. */
function compare(what: unknown, found: Record<string, unknown>, expected: Record<string, unknown>) {
  const wrong = Object.keys(expected).filter((key) => found[key] !== expected[key]);
  if (wrong.length > 0)
    failed.push({ what, wrong: wrong.map((key) => [key, found[key], expected[key]].map(String)) });
}

function program(run: Run) {
  counts.programs++;
  const { program, problems } = assembler.assemble(run.text);
  if (!program) return failed.push({ what: run.text, problems });
  const machine = new Machine(program);
  const top = Number(machine.register_file[31]);
  const end = machine.run(performance.now() + 60_000);
  const registers = Object.fromEntries(
    machine.register_file.slice(0, 31).map((value, i) => [`x${i}`, `0x${value.toString(16)}`]),
  );
  const zeros = Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`x${i}`, "0x0"]));
  const memory = machine.memory.memory;
  if (!memory) throw new Error("no memory");
  return compare(
    run.text,
    {
      image: hex(program.image),
      stop: typeof end === "object" && end.by === "hlt" ? end.at : JSON.stringify(end),
      sp: top - Number(machine.register_file[31]),
      nzcv: machine.nzcv,
      after: hex(new Uint8Array(memory.buffer, 0, program.image.length)),
      ...registers,
    },
    {
      image: run.image,
      stop: run.stop,
      sp: run.sp,
      nzcv: run.nzcv,
      after: run.after ?? run.image,
      ...zeros,
      ...run.x,
    },
  );
}

function refused(text: string) {
  counts.refused++;
  const { program, problems } = assembler.assemble(text);
  const error = problems.find((p) => p.severity === 1);
  if (program || error?.range.start.line !== 1) failed.push({ what: text, problems });
}

function word(entry: Word, { memory, pc, states }: States) {
  counts.words++;
  const state = states[entry.state];
  if (!state || !(all || FORMS.has(entry.form))) return failed.push({ what: entry });
  const image = new Uint8Array(Buffer.from(memory, "hex"));
  new DataView(image.buffer).setUint32(pc, entry.word, true);
  const machine = new Machine({
    image,
    writable: 0,
    entry: pc,
    code: new Map([[pc, 0]]),
    sections: [],
    labels: [],
    expected: [],
    caches: [],
    rangeOf: () => ({ start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }),
  });
  state.x.forEach((value, i) => {
    machine.register_file[i] = BigInt(value);
  });
  machine.register_file[31] = BigInt(state.sp);
  machine.nzcv = state.nzcv;
  try {
    machine.emulation_step(false);
  } catch (error) {
    // A branch to itself ends a program here.
    if (error === "Halt Execution" && Number(entry.pc) === pc) return;
    return failed.push({ what: entry, error: String((error as Error).message ?? error) });
  }
  const changed: Record<string, string> = {};
  state.x.forEach((value, i) => {
    const now = machine.register_file[i] ?? 0n;
    if (now !== BigInt(value)) changed[i] = `0x${now.toString(16)}`;
  });
  const after = new Uint8Array(machine.memory.memory?.buffer ?? new ArrayBuffer(0));
  const bytes: Record<string, number> = {};
  image.forEach((byte, i) => {
    if (after[i] !== byte) bytes[i] = after[i] ?? -1;
  });
  return compare(
    `${entry.is} (${entry.form})`,
    {
      x: JSON.stringify(changed),
      sp: Number(machine.register_file[31]),
      nzcv: machine.nzcv,
      pc: `0x${machine.pc.toString(16)}`,
      bytes: JSON.stringify(bytes),
    },
    {
      x: JSON.stringify(entry.x),
      sp: entry.sp,
      nzcv: entry.nzcv,
      pc: entry.pc,
      bytes: JSON.stringify(entry.bytes),
    },
  );
}

let states: States | undefined;
const forms = new Set<string>();
const differ = new Set<string>();
for (const line of readFileSync(all ?? join(import.meta.dirname, "reference.jsonl"), "utf8")
  .trim()
  .split("\n")) {
  const entry = JSON.parse(line) as Entry;
  if ("source" in entry) console.log(entry.source);
  else if ("refused" in entry) refused(entry.text);
  else if ("text" in entry) program(entry);
  else if ("states" in entry) states = entry;
  else if (states) {
    forms.add(entry.form);
    const before = failed.length;
    word(entry, states);
    if (failed.length > before) differ.add(entry.form);
  }
}
console.log(
  `${counts.programs} programs, ${counts.refused} refused statements, ${counts.words} words of ${forms.size} forms`,
);
if (all) {
  // Loads and stores as another user are not for a program; MSR has a name for each register.
  const same = [...forms].filter((form) => !differ.has(form) && !/^(LDTR|STTR|MSR)/.test(form));
  console.log(same.join(" "));
  process.exit();
}

// `hlt` and `brk` end a program, `svc` calls Linux; the system registers are the programs'.
const untested = [...FORMS].filter(
  (f) => !forms.has(f) && !/^(HLT|BRK|SVC|MRS .*|MSR .*)$/.test(f),
);
if (untested.length > 0) failed.push({ what: "forms without a word", untested });
for (const failure of failed.slice(0, 20)) console.log(`FAIL ${JSON.stringify(failure)}`);
if (failed.length > 0 || counts.programs < 30 || counts.refused < 20 || counts.words < 400) {
  console.log(`${failed.length} failed`);
  process.exit(1);
}
