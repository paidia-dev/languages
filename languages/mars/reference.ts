/**
 * Compares the assembler and the simulator with others that do the same: LLVM's assembler, and
 * QEMU, which runs what either assembles. Run by the `<id>-reference` checks:
 *
 *   node languages/mars/reference.ts <package-dir>
 *
 * An item is a form of an instruction. A program runs it on `CASES` inputs, most of them edge
 * values, and writes what is then in the registers it can change. `reference-<id>.jsonl` has for
 * each item a digest of what QEMU wrote and one of the words that the simulator's assembler made
 * of it, which QEMU ran too, with the same result. Then come lines of data with their bytes.
 *
 * To make the files anew, for another version of a simulator or of QEMU, with `llvm-mc`, `ld.lld`,
 * `llvm-objcopy`, `qemu-riscv32`, `qemu-riscv64` and `qemu-mipsel` on the path:
 *
 *   node languages/mars/reference.ts <package-dir> --write
 *
 * It says where the simulator and QEMU differ, and then writes no file.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInThisContext } from "node:vm";
import type { Dialect } from "./dialect.ts";
import { DIALECTS } from "./dialects.ts";
import { DATA, type Item, type Machine, MIPS, riscvMachine } from "./reference-items.ts";
import { type Define, modules, type Program, STOP } from "./simulator.ts";

const [dir, write] = process.argv.slice(2);
if (!dir) throw new Error("usage: reference.ts <package-dir> [--write]");

/** Items in one program. */
const CHUNK = 40;

const id = (
  JSON.parse(readFileSync(join(dir, "config.json"), "utf8")) as { dialect: Dialect["id"] }
).dialect;
const dialect = DIALECTS[id];
const fresh = modules(
  runInThisContext(`${readFileSync(join(dir, "simulator.js"), "utf8")}\nsimulator`) as Define,
);
const file = join(import.meta.dirname, `reference-${id}.jsonl`);
const machines = id === "riscv" ? [riscvMachine(32), riscvMachine(64)] : [MIPS];

const digest = (bytes: string | Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex").slice(0, 16);

/** What the reference needs beside what the package uses. */
type Memory = Program & { setMemoryBytes(address: number, bytes: number[]): void };

interface Result {
  /** What each item wrote, or why the program did not run. */
  out?: Uint8Array[];
  error?: string;
  /** The words of the program. */
  words: number[];
}

const split = (machine: Machine, items: Item[], out: Uint8Array): Uint8Array[] =>
  items.map((item, i) => {
    const size = machine.cases * machine.row;
    const own = Uint8Array.from(out.subarray(i * size, (i + 1) * size));
    machine.level?.(item, own);
    return own;
  });

/** Assembles the items here. */
function assembled(machine: Machine, items: Item[], delayed: boolean, simulator = fresh()) {
  dialect.prepare(simulator);
  const { text, lines } = machine.program(items, "here", delayed);
  const program = dialect.make(simulator, text) as Memory;
  const { errors } = program.assemble();
  const [error] = Array.from(errors).filter((e) => !e.isWarning);
  if (error) return `${text.split("\n")[error.sourceLine - 1]}: ${error.message}`;
  const statements = Array.from(program.getCompiledStatements())
    .sort((a, b) => a.address - b.address)
    .map(({ sourceLine, binaryStatement }) => ({ sourceLine, word: binaryStatement >>> 0 }));
  return { program, statements, lines };
}

/** As the package's own, it assembles one program after the other. */
const assembler = fresh();

/** The words of an item, in a program of its own: some depend on where they stand. */
function wordsOf(machine: Machine, item: Item): string {
  const alone = assembled(machine, [item], machine.delays, assembler);
  if (typeof alone === "string") return alone;
  const [from = 0, to = 0] = alone.lines[0] ?? [];
  return alone.statements
    .filter(({ sourceLine }) => sourceLine > from && sourceLine <= to)
    .map(({ word }) => word.toString(16))
    .join(" ");
}

/** Assembles and runs the items here. */
async function here(machine: Machine, items: Item[], delayed: boolean): Promise<Result> {
  const made = assembled(machine, items, delayed);
  if (typeof made === "string") return { error: made, words: [] };
  const { program } = made;
  const words = made.statements.map(({ word }) => word);
  program.setUndoEnabled(false);
  program.initialize(false);
  for (const [label, bytes] of Object.entries(machine.inputs))
    program.setMemoryBytes(
      program.getAddressOfLabel(label),
      Array.from(new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length)),
    );
  const out: Uint8Array[] = [];
  program.registerHandler("stdOut", (bytes: ArrayLike<number>) => {
    out.push(Uint8Array.from(bytes));
  });
  try {
    while ((await program.simulateWithLimit(1_000_000)) === STOP.limit);
  } catch (error) {
    return { error: (error as Error).message, words };
  }
  return { out: split(machine, items, Buffer.concat(out)), words };
}

const work = write ? mkdtempSync(join(tmpdir(), "reference-")) : "";
function tool(name: string, args: string[]) {
  const { status, signal, stdout, stderr, error } = spawnSync(name, args, {
    // Where a program that crashes in QEMU leaves its memory.
    cwd: work,
    maxBuffer: 1 << 28,
  });
  if (error) throw error;
  return { stdout, failed: status !== 0 ? `${name}: ${signal ?? status} ${stderr}` : undefined };
}

/** Assembles with LLVM and runs with QEMU: the items, or the words that were made of them here. */
function there(machine: Machine, items: Item[], delayed: boolean, words?: number[]): Result {
  const [source, object, linked] = ["s", "o", "out"].map((end) => join(work, `a.${end}`)) as [
    string,
    string,
    string,
  ];
  writeFileSync(source, machine.program(items, words ?? "there", delayed).text);
  for (const [name, args] of [
    ["llvm-mc", [...machine.assembler, "-filetype=obj", "-o", object, source]],
    [
      "ld.lld",
      ["-Ttext=0x400000", "-Tdata=0x10010000", "-e", "main", "-z", "norelro", "-o", linked, object],
    ],
  ] as [string, string[]][]) {
    const { failed } = tool(name, args);
    if (failed) return { error: failed, words: [] };
  }
  const { stdout, failed } = tool(machine.emulator[0] ?? "", [
    ...machine.emulator.slice(1),
    linked,
  ]);
  return {
    ...(failed ? { error: failed } : { out: split(machine, items, stdout) }),
    words: [],
  };
}

type Entry = [name: string, result: string, words: string];
let failures = 0;
const fail = (message: string) => {
  failures++;
  console.log(message);
};

/** The items one after the other in programs, each with what `each` says of it. */
async function inChunks<T>(items: Item[], each: (items: Item[]) => Promise<T[] | undefined>) {
  const found: T[] = [];
  for (let i = 0; i < items.length; i += CHUNK) {
    const chunk = items.slice(i, i + CHUNK);
    const all = await each(chunk);
    if (all) found.push(...all);
    // One of them stops the program: each alone.
    else for (const item of chunk) found.push(...((await each([item])) ?? []));
  }
  return found;
}

/** What QEMU gives for the items, where the simulator gives the same. */
async function record(machine: Machine): Promise<Entry[]> {
  const items = machine.items(fresh());
  const { delays } = machine;
  return inChunks<Entry>(items, async (chunk) => {
    const name = machine.name(chunk[0] as Item);
    const alone = chunk.length === 1;
    const own = await here(machine, chunk, delays);
    if (!own.out) {
      if (alone) fail(`${name}\n  here: ${own.error}`);
      return undefined;
    }
    const words = there(machine, chunk, delays, own.words);
    // LLVM has no such form, or means another by it: what QEMU makes of the words is all there is.
    const other = chunk.some((item) => item.own) ? undefined : there(machine, chunk, false);
    if (other?.error && !alone) return undefined;
    if (alone && other?.error) console.log(`only by its words: ${name}`);
    for (const [who, result] of [
      ["its words", words],
      ["LLVM's", other?.error ? undefined : other],
    ] as const) {
      if (!result) continue;
      const at = result.out?.findIndex((out, i) => !Buffer.from(out).equals(own.out?.[i] ?? out));
      if (result.error || at !== -1) {
        if (alone)
          fail(
            `${name}\n  QEMU, ${who}: ${result.error ?? machine.first(own.out[0], result.out?.[0])}`,
          );
        return undefined;
      }
    }
    return chunk.map((item, i) => [
      machine.name(item),
      digest(own.out?.[i] ?? ""),
      digest(wordsOf(machine, item)),
    ]);
  });
}

/** Compares the simulator with what the file has for the items, which stand there in their order. */
async function compare(machine: Machine, entries: Entry[]) {
  let count = 0;
  const items = machine.items(fresh());
  if (items.length !== entries.length)
    fail(`${machine.title} has ${items.length} items, and the file ${entries.length}`);
  const known = new Map(items.map((item, i) => [item, entries[i]]));
  for (const delayed of machine.delays ? [false, true] : [false])
    await inChunks(items, async (chunk) => {
      const own = await here(machine, chunk, delayed);
      if (!own.out) {
        if (chunk.length === 1) fail(`${machine.name(chunk[0] as Item)}\n  ${own.error}`);
        return undefined;
      }
      chunk.forEach((item, i) => {
        const name = machine.name(item);
        const entry = known.get(item);
        if (entry?.[0] !== name) fail(`${name}\n  is not in its place in the file`);
        else if (entry[1] !== digest(own.out?.[i] ?? "")) fail(`${name}\n  gives another result`);
        else if (delayed === machine.delays && entry[2] !== digest(wordsOf(machine, item)))
          fail(`${name}\n  has other words: ${wordsOf(machine, item)}`);
        count += machine.cases;
      });
      return [];
    });
  console.log(`${machine.title}: ${count} cases`);
}

/** The bytes of lines of data here; null if they are refused. */
function dataHere(line: string): string | null {
  const simulator = fresh();
  dialect.prepare(simulator);
  const program = dialect.make(simulator, `.data\n${line}\n.text\nmain: nop\n`);
  if (program.assemble().hasErrors) return null;
  return Buffer.from(Uint8Array.from(program.readMemoryBytes(0x10010000, 64))).toString("hex");
}

/** The same by LLVM. */
function dataThere(machine: Machine, line: string): string | null {
  const [source, object, bytes] = ["s", "o", "bin"].map((end) => join(work, `d.${end}`)) as [
    string,
    string,
    string,
  ];
  writeFileSync(source, `.data\n${line}\n.text\nmain: nop\n`);
  const linked = join(work, "d.out");
  for (const [name, args] of [
    ["llvm-mc", [...machine.assembler, "-filetype=obj", "-o", object, source]],
    ["ld.lld", ["-Ttext=0x400000", "-Tdata=0x10010000", "-e", "main", "-o", linked, object]],
    ["llvm-objcopy", ["-O", "binary", "--only-section=.data", linked, bytes]],
  ] as [string, string[]][])
    if (tool(name, args).failed) return null;
  return Buffer.concat([readFileSync(bytes), Buffer.alloc(64)])
    .subarray(0, 64)
    .toString("hex");
}

/** Zeros at the end say nothing. */
const short = (bytes: string | null) => bytes?.replace(/(00)+$/, "") ?? null;

if (write) {
  const entries: unknown[] = [];
  for (const machine of machines) entries.push(...(await record(machine)));
  const machine = machines[0] as Machine;
  for (const entry of DATA[id]) {
    const [line, same] = typeof entry === "string" ? [entry, entry] : entry;
    const own = short(dataHere(line));
    const other = short(dataThere(machine, same));
    if (own !== null && other !== own)
      fail(`${JSON.stringify(line)}\n  here ${own}, by LLVM ${other}`);
    entries.push([line, own]);
  }
  if (failures === 0) {
    writeFileSync(file, `${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`);
    console.log(`${file}: ${entries.length} lines`);
  }
} else {
  const entries = readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Entry | [line: string, bytes: string | null]);
  const known = entries.filter((entry): entry is Entry => entry.length === 3);
  const data = entries.filter((entry) => entry.length === 2);
  for (const machine of machines) {
    const prefix = machine.name({ text: "" } as Item);
    await compare(
      machine,
      known.filter(([name]) => name.startsWith(prefix)),
    );
  }
  for (const [line, bytes] of data) {
    const own = short(dataHere(line));
    if (own !== bytes) fail(`${JSON.stringify(line)}\n  is ${own}, not ${bytes}`);
  }
  console.log(`${data.length} lines of data`);
}
if (failures > 0) {
  console.log(`${failures} differ`);
  process.exit(1);
}
