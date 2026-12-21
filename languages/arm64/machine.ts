/**
 * ASim's simulator without its page: a subclass that runs a program LLVM
 * assembled (assembler.ts), with nothing on a screen. ASim's code stays as it is
 * (asim.ts); this file replaces the methods that touch the page, gives the
 * machine its memory, stops what a processor under an operating system would
 * stop too, and records each address the program wrote.
 *
 * The memory is the program (its code from address 0, then its data), a gap,
 * and a stack, at whose end `sp` starts. Every other register starts at 0.
 */
import type { Decoded, SimTool } from "./asim.ts";
import type { Program } from "./assembler.ts";

/** Why a program stopped, and at which address. */
export type End =
  /** An instruction that ends it, with its number. */
  | { by: "hlt" | "brk"; at: number; code: number }
  /** A branch to itself, or `ret` with nothing to return to. */
  | { by: "itself" | "ret"; at: number }
  /** It asks for a key again and again, and the input has ended. */
  | { by: "keys"; at: number }
  | { by: "fault"; at: number; message: string };

/** A word `.mverify` checks after `hlt`. */
export interface Verified {
  address: number;
  expected: number;
  found: number;
}

const STACK = 64 * 1024;
/** What stands between the data and the stack, at least: nothing may be read or written there. */
const GAP = 4096;
/** The instructions between two looks at the clock. */
const BATCH = 20_000;
/** The reads of the console after the end of input, with nothing printed between, that end a run. */
const MAX_IDLE_READS = 100_000;
const NOP = 0xd503201f;
/** The number of `sp` in the register file. */
const SP = 31;

/** Thrown by `console_input` when the program asks for a key that is not there yet. */
const WAITING = Symbol("waiting for a key");
/** Thrown by the `ret` that has nothing to return to. */
const NOWHERE = Symbol("ret at the top level");
/** Thrown where the program goes on at an address without an instruction. */
const NO_INSTRUCTION = Symbol("no instruction");
/** What an address in the gap becomes: ASim refuses it as outside the memory. */
const OUTSIDE = 2 ** 52;

/** What this machine stops and ASim does not, in words. */
class Fault {
  readonly message: string;
  constructor(message: string) {
    this.message = message;
  }
}

const hex = (n: number | bigint) => `0x${n.toString(16)}`;

/** The machine's class, on ASim's as loaded. */
export function machineOn(SimTool: SimTool) {
  /** The program's memory, which refuses what may not be written and notes the rest. */
  class WatchedMemory extends SimTool.Memory {
    /** The bytes of the last write that started at each address; 0 for none. */
    writes = new Uint8Array(0);
    /** The end of the code, and of all that may only be read. */
    code = 0;
    writable = 0;

    #check(address: number) {
      if (address < this.writable)
        throw new Fault(
          address < this.code
            ? `address ${hex(address)} is in the program's code, which nothing may write`
            : `address ${hex(address)} is in a section that is only read`,
        );
    }

    override write_bigint8(address: number, value: bigint) {
      this.#check(address);
      super.write_bigint8(address, value);
      this.writes[address] = 1;
    }
    override write_bigint16(address: number, value: bigint) {
      this.#check(address);
      super.write_bigint16(address, value);
      this.writes[address] = 2;
    }
    override write_bigint32(address: number, value: bigint) {
      this.#check(address);
      super.write_bigint32(address, value);
      this.writes[address] = 4;
    }
    override write_bigint64(address: number, value: bigint) {
      this.#check(address);
      super.write_bigint64(address, value);
      this.writes[address] = 8;
    }
  }

  return class Machine extends SimTool.ASim {
    /** What `hlt` found where `.mverify` looks. */
    verified: Verified[] = [];
    /** What the program printed since it was last taken. */
    printed = "";

    #program: Program;
    #keys: string[] = [];
    #keysAt = 0;
    #closed = false;
    #idle = 0;
    /** The instruction that waits for a key. */
    #waiting: Decoded | undefined;
    /** The address of the instruction before the one that runs. */
    #before = 0;
    /** Where the stack starts; the gap before it starts at the program's end. */
    #stack: number;
    /** The last address in the gap. */
    #inGap = 0;

    constructor(program: Program) {
      super({ innerHTML: "" }, false);
      this.#program = program;
      const { image, sections, writable } = program;
      const memory = this.memory as WatchedMemory;
      memory.code = Math.max(0, ...sections.filter((s) => s.code).map((s) => s.end));
      memory.writable = writable;
      this.#stack = Math.ceil((image.length + GAP) / 16) * 16;
      const all = new Uint8Array(this.#stack + STACK);
      all.set(image);
      memory.writes = new Uint8Array(all.length);
      this.caches = program.caches.map((shape) => new SimTool.Cache(shape));
      this.assembler_memory = new DataView(all.buffer);
      this.source_map = [];
      this.emulation_reset();
      this.pc = BigInt(program.entry);
      this.register_file[SP] = BigInt(all.length);
    }

    // The page's part, without a page.

    override setup_gui() {}
    override left_pane_only() {}
    override process_configuration() {}
    override cpu_gui_setup() {}
    override reset_controls() {}
    override fill_in_simulator_gui() {}
    override clear_message() {}
    override clear_highlights() {}
    override next_pc() {}

    override emulation_initialize() {
      super.emulation_initialize();
      this.memory = new WatchedMemory(true);
    }

    // What this machine stops.

    override handler_info() {
      super.handler_info();
      const guard = (name: string, check: (tool: this, info: Decoded) => void) => {
        const run = this.handlers[name];
        this.handlers[name] = (tool, info, display) => {
          check(tool as this, info);
          run?.(tool, info, display);
        };
      };
      guard("br", (tool, info) => {
        // Nothing called this code: ASim would start again at address 0.
        if (info.opcode === "ret" && info.n === 30 && tool.register_file[30] === 0n) throw NOWHERE;
      });
      for (const name of ["ldst", "ldstp"])
        guard(name, (tool, info) => {
          const sp = tool.register_file[SP] ?? 0n;
          if (info.n === SP && sp & 15n)
            throw new Fault(
              `\`sp\` is ${hex(sp)}, no multiple of 16, and a processor loads and stores through no other`,
            );
        });
    }

    /** The place of an address in the memory. */
    override va_to_phys(address: bigint): number {
      const at = Number(address);
      if (at < this.#program.image.length || at >= this.#stack) return at;
      this.#inGap = at;
      return OUTSIDE;
    }

    /** Decodes the instruction at `address`, once; data is none, whatever it looks like. */
    override disassemble(address: number, pc: bigint) {
      const code = this.#program.code.has(address);
      // What aligns code is filled with `nop`.
      const padding = () =>
        address % 4 === 0 &&
        address < (this.memory as WatchedMemory).code &&
        this.memory.memory?.getUint32(address, true) === NOP;
      if (!code && !padding()) throw NO_INSTRUCTION;
      return super.disassemble(address, pc);
    }

    // The simulator.

    /** The bytes of the last write that started at each address; 0 for none. */
    get writes(): Uint8Array {
      return (this.memory as WatchedMemory).writes;
    }

    /** The label at `address` or the nearest before it in its section, as `name+4`. */
    labelAt(address: number): string {
      const { labels, sections, image } = this.#program;
      if (address >= image.length) return "(the stack)";
      const base = sections.findLast((s) => s.start <= address)?.start ?? 0;
      const near = labels.findLast(([, at]) => at <= address && at >= base);
      if (!near) return "";
      const [name, at] = near;
      return at === address ? name : `${name}+${address - at}`;
    }

    /** The reader's text: what the console gives next, a key at a time. */
    type(text: string) {
      // One at a time by UTF-16 units, as ASim's console takes and prints them.
      this.#keys = this.#keys.slice(this.#keysAt).concat(text.split(""));
      this.#keysAt = 0;
    }

    /** The input has ended: from now on the console reads 0, "no key". */
    close() {
      this.#closed = true;
    }

    /**
     * Runs until `deadline` (of `performance.now()`), and gives why the program
     * stopped, `"key"` if it waits for a key (`type` or `close`, then run again), or
     * undefined if it still runs.
     */
    run(deadline: number): End | "key" | undefined {
      let at = this.pc;
      let before = BigInt(this.#before);
      try {
        if (this.#waiting) {
          const waiting = this.#waiting;
          this.#waiting = undefined;
          waiting.handler(this, waiting, false);
          before = at;
        }
        for (;;) {
          for (let i = 0; i < BATCH; i++) {
            at = this.pc;
            this.emulation_step(false);
            before = at;
          }
          if (performance.now() >= deadline) {
            this.#before = Number(before);
            return undefined;
          }
        }
      } catch (thrown) {
        return this.#stopped(thrown, Number(at), Number(before));
      }
    }

    #stopped(thrown: unknown, at: number, before: number): End | "key" {
      const info = this.inst_decode[at / 4];
      if (thrown === WAITING) {
        this.#waiting = info;
        this.#before = before;
        return this.#closed ? { by: "keys", at } : "key";
      }
      if (thrown === NOWHERE) return { by: "ret", at };
      if (thrown === "Halt Execution") {
        const by = info?.opcode;
        return by === "hlt" || by === "brk"
          ? { by, at, code: Number(info?.j) }
          : { by: "itself", at };
      }
      // Its line is that of the instruction that led there.
      if (thrown === NO_INSTRUCTION)
        return {
          by: "fault",
          at: before,
          message:
            this.ncycles <= 1
              ? "there is no instruction to start with"
              : at === before + 4
                ? "the program runs on past its last instruction here: end it with `hlt`"
                : `the program goes on at address ${hex(this.pc)}, where there is no instruction`,
        };
      return { by: "fault", at, message: this.#fault(thrown, info) };
    }

    /** What went wrong at run time, in words. */
    #fault(thrown: unknown, info: Decoded | undefined): string {
      if (thrown instanceof Fault) return thrown.message;
      const message = String(thrown);
      const outside = /^memory address (0x[0-9a-f]+)/.exec(message)?.[1];
      if (outside) {
        const at = Number(outside) === OUTSIDE ? this.#inGap : Number(outside);
        if (info?.n === SP)
          return at < this.#stack
            ? `the stack is full: it has ${STACK / 1024} KiB`
            : "nothing is on the stack here: this is past its start";
        const address = at >= 2 ** 63 ? "a negative address" : `address ${hex(at)}`;
        const end = this.#program.image.length;
        return `${address} is outside the program's memory${end > 0 ? `, which ends at ${hex(end - 1)}` : ""}`;
      }
      if (message.startsWith("Unimplemented"))
        return "this calls an operating system, and there is none here: print with `msr console, x0`, end with `hlt`";
      return message;
    }

    override console_output(char: string) {
      this.printed += char;
      this.#idle = 0;
    }

    override console_input(): string | undefined {
      const key = this.#keys[this.#keysAt];
      if (key !== undefined) {
        this.#keysAt++;
        return key;
      }
      if (!this.#closed || ++this.#idle > MAX_IDLE_READS) throw WAITING;
      return undefined;
    }

    override verify_memory() {
      const memory = this.memory.memory;
      if (!memory) return;
      for (const [address, expected] of this.#program.expected) {
        const inside = address >= 0 && address + 4 <= memory.byteLength;
        this.verified.push({
          address,
          expected,
          found: inside ? memory.getUint32(address, true) : Number.NaN,
        });
      }
    }
  };
}

export type Machine = InstanceType<ReturnType<typeof machineOn>>;
