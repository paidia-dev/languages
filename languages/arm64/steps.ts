/** Watches a program's steps (../steps.ts) on the machine: its registers, flags and memory. */
import { type Change, type Step, Steps } from "../steps.ts";
import type { Program } from "./assembler.ts";
import type { Outcome } from "./execute.ts";
import type { Machine } from "./machine.ts";
import { hex, whole } from "./show.ts";

const FLAGS = ["N", "Z", "C", "V"];

/** The machine's state between two instructions. */
const state = (machine: Machine) => ({
  registers: Array.from(machine.register_file.slice(0, 32)),
  flags: machine.nzcv,
});

function changes(machine: Machine, before: ReturnType<typeof state>): Change[] {
  const after = state(machine);
  const found = after.registers.flatMap((value, i): Change[] => {
    const old = before.registers[i] ?? 0n;
    if (value === old) return [];
    const signed = (bits: bigint) => whole(BigInt.asIntN(64, bits));
    return [
      [i === 31 ? "sp" : `x${i}`, signed(old), signed(value), hex(BigInt.asUintN(64, value))],
    ];
  });
  for (const [i, name] of FLAGS.entries()) {
    const [old, now] = [before.flags, after.flags].map((all) => (all >> (3 - i)) & 1);
    if (old !== now) found.push([name, old ?? 0, now ?? 0, null]);
  }
  for (const { address, size, before, after } of machine.stored()) {
    const label = machine.labelAt(address);
    found.push([
      label ? `${hex(address)} ${label}` : hex(address),
      whole(before),
      whole(after),
      hex(BigInt.asUintN(8 * size, after), 2 * size),
    ]);
  }
  return found;
}

/** Runs the program an instruction at a time, to its end or until there are steps enough. */
export async function watch(
  { machine, program, text }: { machine: Machine; program: Program; text: string },
  io: { read(): Promise<string | null>; signal: AbortSignal },
  /** The line of an address, in words. */
  line: (at: number) => string,
  firstLine: number,
): Promise<{ steps: Steps; outcome?: Outcome }> {
  const steps = new Steps();
  const lines = text.split("\n");
  /** The addresses of the instructions that a statement has: that of a macro may have several. */
  const together = new Map<number, number[]>();
  for (const [at, index] of program.code) {
    const made = together.get(index);
    if (made) made.push(at);
    else together.set(index, [at]);
  }
  machine.stored();
  while (!steps.full) {
    const at = Number(machine.pc);
    const before = state(machine);
    let end = machine.step();
    if (end === "input") {
      const given = await io.read();
      if (io.signal.aborted) return { steps, outcome: { by: "stopped" } };
      if (given === null) machine.close();
      else machine.type(`${given}\n`);
      end = machine.step();
    }
    const outcome = end === "input" ? undefined : end;
    const index = program.code.get(at);
    const range = index === undefined ? undefined : program.rangeOf(index);
    const made = together.get(index ?? -1) ?? [];
    const which = made.length > 1 ? ` (${made.indexOf(at) + 1}/${made.length})` : "";
    // A program that went where no instruction is has taken no step there.
    if (range || !outcome) {
      const next = Number(machine.pc);
      const step: Step = {
        title: range
          ? `${(lines[range.start.line] ?? "").slice(range.start.character, range.end.character)}${which}`
          : "nop",
        changes: changes(machine, before),
        printed: machine.printed(),
        next: outcome || next === at + 4 ? undefined : line(next),
      };
      if (range && range.start.line >= firstLine) step.range = range;
      else if (range) step.title = `${line(at)}: ${step.title}`;
      steps.add(step);
    }
    if (outcome) return { steps, outcome };
  }
  return { steps };
}
