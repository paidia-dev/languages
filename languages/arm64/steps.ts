/** Watches a program's steps (../steps.ts) on the machine. */
import { parts, type Seen, type Step, Steps } from "../steps.ts";
import { dataOf, type Look } from "../steps-memory.ts";
import { flags, number, type Place } from "../steps-values.ts";
import type { Decoded } from "./asim.ts";
import type { Program } from "./assembler.ts";
import type { Outcome } from "./execute.ts";
import type { Machine } from "./machine.ts";

const FLAGS = ["N", "Z", "C", "V"];
const [LINK, SP] = [30, 31];
/** From here to `x30` a function gives the registers back as it found them. */
const FIRST_SAVED = 19;
const WORD = 8;
const CALL = /^blr?$/;

/**
 * Which registers and places in the memory hold an address. A number alone does not tell, as ASim's memory starts at
 * 0: 12 may be a count, or the instruction at 12. So this follows them from where they are made (`adr`, `bl`, `sp`,
 * `ldr x0, =label`, `.quad label`), over sums, copies, loads and stores.
 */
class Addresses {
  readonly #registers = new Set([SP]);
  readonly #places = new Set<number>();

  constructor({ image, labels }: Program, text: string) {
    const lists = text.match(/\.(?:quad|xword|dword|8byte)\s.*/g) ?? [];
    const names = new Set(lists.join(" ").match(/(?<![\w.$])[A-Za-z_.$][\w.$]*/g));
    const made = new Set(labels.flatMap(([name, at]) => (names.has(name) ? [BigInt(at)] : [])));
    const view = new DataView(image.buffer, image.byteOffset, image.length);
    if (made.size > 0)
      for (let at = 0; at + WORD <= image.length; at += WORD)
        if (made.has(view.getBigUint64(at, true))) this.#places.add(at);
  }

  has(register: number | undefined): boolean {
    return register !== undefined && this.#registers.has(register);
  }

  isAt(place: number): boolean {
    return this.#places.has(place);
  }

  #set(register: number | undefined, isAddress: boolean) {
    if (register === undefined) return;
    if (isAddress) this.#registers.add(register);
    else this.#registers.delete(register);
  }

  /** Follows an instruction that ran. `before` are the registers as it found them. */
  follow(info: Decoded, before: readonly bigint[], isLabel: boolean) {
    const { iclass, opcode, dest, n, m } = info;
    if (iclass === "ldst" || iclass === "ldstp") this.#moves(info, before);
    else if (iclass === "adr") this.#set(dest, true);
    else if (opcode === "bl" || opcode === "blr") this.#set(LINK, true);
    else if (opcode === "svc") this.#set(0, false);
    else if (iclass === "ldr_literal") this.#set(dest, isLabel);
    else if (/^(adds?|orr|and|csel)$/.test(opcode)) this.#set(dest, this.has(n) || this.has(m));
    else if (/^subs?$/.test(opcode)) this.#set(dest, this.has(n) && !this.has(m));
    else this.#set(dest, false);
  }

  #moves(
    { iclass, opcode, d, e, n, m = 0, s, osel, offset, shamt }: Decoded,
    before: readonly bigint[],
  ) {
    let to = before[n] ?? 0n;
    // `[x0], #8` adds after it; `[x0, w1, uxtw]` is not followed.
    if (iclass === "ldstp" ? s !== 1 : osel < 2) to += offset;
    if (iclass === "ldst" && osel === 4) to += (before[m] ?? 0n) << shamt;
    const isFollowed = iclass === "ldstp" || osel < 3 || osel === 4;
    for (const [i, register] of (iclass === "ldstp" ? [d, e] : [d]).entries()) {
      const at = Number(BigInt.asUintN(64, to)) + WORD * i;
      if (opcode.startsWith("ld")) this.#set(register, isFollowed && this.#places.has(at));
      else if (this.has(register) && isFollowed) this.#places.add(at);
      else this.#places.delete(at);
    }
  }
}

/** Runs the program an instruction at a time, to its end or until there are steps enough. */
export async function watch(
  { machine, program, text }: { machine: Machine; program: Program; text: string },
  io: { read(): Promise<string | null>; signal: AbortSignal },
  /** The line of an address, in words. */
  line: (at: number) => string,
  firstLine: number,
): Promise<{ steps: Steps; outcome?: Outcome }> {
  const lines = text.split("\n");
  const labels = new Set(program.labels.map(([name]) => name));
  const part = parts(program.code);
  const top = machine.writes.length;
  const addresses = new Addresses(program, text);

  const known = new Map<bigint, Place>();
  const place = (bits: bigint): Place => {
    let found = known.get(bits);
    if (!found) {
      const at = Number(bits);
      const index = program.code.get(at);
      const range = index === undefined ? undefined : program.rangeOf(index);
      found = {
        name: at < machine.stack ? machine.labelAt(at) : "",
        range: range && range.start.line >= firstLine ? range : undefined,
      };
      known.set(bits, found);
    }
    return found;
  };
  const look: Look = {
    word: WORD,
    top,
    bottom: machine.stack,
    read(address, size) {
      const { memory } = machine.memory;
      return memory
        ? new Uint8Array(memory.buffer, memory.byteOffset + address, size).slice()
        : new Uint8Array(size);
    },
    initial(address, size) {
      const bytes = new Uint8Array(size);
      bytes.set(program.image.subarray(address, address + size));
      return bytes;
    },
    label: (address) => machine.labelAt(address),
    leads: (bits, at) => (addresses.isAt(at) ? place(bits) : undefined),
    data: dataOf(
      text,
      4,
      program.labels,
      program.sections.filter(({ code }) => !code),
    ),
  };
  const seen = (): Seen => ({
    registers: [
      ...machine.register_file.slice(0, SP + 1).map((bits, i) => ({
        name: i === SP ? "sp" : `x${i}`,
        ...number(bits, 64, addresses.has(i) ? place(BigInt.asUintN(64, bits)) : undefined),
      })),
      flags(
        FLAGS.filter((_, i) => (machine.nzcv >> (FLAGS.length - 1 - i)) & 1),
        FLAGS,
      ),
    ],
    sp: Number(machine.register_file[SP]),
  });

  /** Where a number that an instruction stores came from. */
  const source = (register: number): string | undefined => {
    if (register >= SP) return undefined;
    if (register === LINK && addresses.has(LINK)) return "return to";
    return `${register >= FIRST_SAVED ? "saved" : "from"} x${register}`;
  };

  const entry = Number(machine.pc);
  const steps = new Steps(look, seen(), { entry, name: machine.labelAt(entry) });
  machine.stored();
  while (!steps.full) {
    const at = Number(machine.pc);
    const before = machine.register_file.slice();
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
    // A program that went where no instruction is has taken no step there.
    if (range || !outcome) {
      const next = Number(machine.pc);
      const statement = range
        ? (lines[range.start.line] ?? "").slice(range.start.character, range.end.character)
        : "nop";
      const info = machine.inst_decode[at / 4];
      if (info)
        addresses.follow(info, before, labels.has(/=\s*([\w.$]+)/.exec(statement)?.[1] ?? ""));
      const step: Step = {
        title: `${statement}${part(at)}`,
        stores: machine.stored().map((store, i) => ({
          ...store,
          from: info && /^st/.test(info.opcode) ? source(i === 0 ? info.d : info.e) : undefined,
        })),
        printed: machine.printed(),
        next: outcome || next === at + 4 ? undefined : line(next),
        pc: next,
        call:
          info && CALL.test(info.opcode)
            ? { name: machine.labelAt(next), back: at + 4 }
            : undefined,
      };
      if (range && range.start.line >= firstLine) step.range = range;
      else if (range) step.title = `${line(at)}: ${step.title}`;
      steps.add(step, seen());
    }
    if (outcome) return { steps, outcome };
  }
  return { steps };
}
