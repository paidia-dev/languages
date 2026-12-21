/**
 * Runs ASim's own test programs on this package's build of it, assembled by LLVM.
 * Run by the `arm64-asim-tests` check:
 *
 *   node languages/arm64/asim-tests.ts <package-dir> <asim's tests/>
 *
 * A program that tests instructions ends at `hlt #0` if each did what it should,
 * and at `hlt #1` where one did not. ADAPTED lists what the programs need where
 * ASim's own assembler reads a text differently, or where this package stops what
 * ASim lets pass. Not run: `verify_assembly.s`, which tests ASim's assembler, and
 * the four programs without a result. `strlen.s` is the exercise that
 * `test_strlen.s` checks, solved in `strlen_solution.s`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runInThisContext } from "node:vm";
import type { SimTool } from "./asim.ts";
import { Assembler } from "./assembler.ts";
import { machineOn } from "./machine.ts";

const [dir, tests] = process.argv.slice(2);
if (!dir || !tests) throw new Error("usage: asim-tests.ts <package-dir> <tests-dir>");
const assembler = new Assembler(new WebAssembly.Module(readFileSync(join(dir, "assembler.wasm"))));
const asim = readFileSync(join(dir, "asim.js"), "utf8");
const Machine = machineOn(runInThisContext(`${asim}\nSimTool`) as SimTool);

type Edit = [from: string | RegExp, to: string];
/** ASim takes a label's address as a constant, `mov`'s too; LLVM's `adr` makes it. */
const ADDRESS: Edit = [/mov (x\d+),\s?#(A|B|C|string|1f|c0001|starget)\b/g, "adr $1,$2"];
const ADAPTED: Record<string, Edit[]> = {
  "caches.s": [ADDRESS],
  "strlen_solution.s": [[".include", "//"]],
  "test_strlen.s": [ADDRESS],
  // They write into their code, and load through a `sp` that is no multiple of 16.
  "test_B_IMM_REG.s": [["_test_state:\n", ".data\n.balign 16\n_test_state:\n"]],
  "test_LDST_REG.s": [["_store_data:\n", ".data\n_store_data:\n"]],
  "test_LDST_UN_PRE_POST.s": [
    ["_array_start:\n", ".data\n.balign 16\n_array_start:\n"],
    [/_array_end:\n/, "_array_end: .space 16\n"],
    ["add\tsp, x0, #0xc", "add\tsp, x0, #0x10"],
    ["ldur\tx1, [x0,#12]", "ldur\tx1, [x0,#16]"],
  ],
  // `.long` has 8 bytes in ASim and 4 elsewhere; `b.nv` branches never in ASim, and always
  // on a processor.
  "verify_simulation.s": [
    [/\.long\b/g, ".quad"],
    [/btest b\.al, b\.nv/g, "b.al .+8; hlt #1"],
    // The pages of two addresses below 4096: LLVM adds to an address, and does no more with it.
    [/\((start|end) & ~0xFFF\)/g, "0"],
    ADDRESS,
  ],
};

function read(name: string): string {
  // LLVM wants the number.
  let text = readFileSync(join(tests as string, name), "utf8").replace(
    /\bhlt(?=\s*($|\/\/))/gm,
    "hlt #0",
  );
  for (const [from, to] of ADAPTED[name] ?? []) {
    if (typeof from === "string" ? !text.includes(from) : text.search(from) < 0)
      throw new Error(`${name} has no ${from}`);
    text = text.replace(from, to);
  }
  return text;
}

let failed = 0;
function passes(name: string, text: string) {
  const { program, problems } = assembler.assemble(text);
  const machine = program && new Machine(program);
  const end = machine?.run(performance.now() + 60_000);
  const right =
    typeof end === "object" &&
    end.by === "hlt" &&
    end.code === 0 &&
    machine?.verified.every((v) => v.found === v.expected);
  console.log(`${right ? "ok  " : "FAIL"} ${name}`);
  if (right) return;
  failed++;
  const index = typeof end === "object" ? program?.code.get(end.at) : undefined;
  const line = index === undefined ? undefined : program?.rangeOf(index).start.line;
  const at = line === undefined ? undefined : text.split("\n").slice(line - 3, line + 1);
  console.log(JSON.stringify({ problems: problems.slice(0, 5), end, at }, null, 1));
}

const programs = readdirSync(tests).filter(
  (name) => /^(test_.*|verify_simulation|caches)\.s$/.test(name) && name !== "test_strlen.s",
);
if (programs.length < 18) throw new Error(`only ${programs.length} programs in ${tests}`);
for (const name of programs) passes(name, read(name));
passes(
  "test_strlen.s with strlen_solution.s",
  `${read("test_strlen.s")}\n${read("strlen_solution.s")}`,
);
if (failed > 0) process.exit(1);
