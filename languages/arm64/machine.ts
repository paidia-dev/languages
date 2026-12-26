/**
 * ASim's simulator without its page: a subclass that runs a program LLVM
 * assembled (assembler.ts), with nothing on a screen. ASim's code stays as it is
 * (asim.ts); this file replaces the methods that touch the page, gives the
 * machine its memory, stops what a processor under an operating system would
 * stop too, answers the calls of Linux it knows, and records each address the
 * program wrote.
 *
 * The memory is the program (its code from address 0, then its data), a gap,
 * and a stack, at whose end `sp` starts. Every other register starts at 0.
 */
import type { Decoded, SimTool } from "./asim.ts";
import type { Program } from "./assembler.ts";
import { MACOS, MACOS_SVC } from "./messages.ts";

/** Why a program stopped, and at which address. */
export type End =
  /** An instruction that ends it, with its number. */
  | { by: "hlt" | "brk"; at: number; code: number }
  /** A branch to itself, or `ret` with nothing to return to. */
  | { by: "itself" | "ret"; at: number }
  /** Linux's `exit`, with the status. */
  | { by: "exit"; at: number; code: number }
  /** It reads again and again, and the input has ended. */
  | { by: "input"; at: number }
  | { by: "fault"; at: number; message: string };

/** What the program printed, a piece for each change of the stream. */
export interface Printed {
  stream: "stdout" | "stderr";
  text: string;
}

/** A word `.mverify` checks at the end. */
export interface Verified {
  address: number;
  expected: number;
  found: number;
}

/** A store of the program, and the number that stood there before. */
export interface Store {
  address: number;
  size: number;
  before: bigint;
}

const STACK = 64 * 1024;
/** What stands between the data and the stack, at least: nothing may be read or written there. */
const GAP = 4096;
/** The instructions between two looks at the clock. */
const BATCH = 20_000;
/** The reads after the end of input, with nothing printed between, that end a run. */
const MAX_IDLE_READS = 100_000;
/** The printed characters that end a slice: calls can print a gigabyte between two looks at the clock. */
const MAX_PENDING = 1024 * 1024;
const NOP = 0xd503201f;
/** The number of `sp` in the register file. */
const SP = 31;

/** The calls of Linux on arm64 that this machine answers, by their numbers there. */
const CALLS = { read: 63, write: 64, exit: 93, exit_group: 94 };
/** Its errors, as a call's result. */
const EBADF = -9;
const EFAULT = -14;
/** The end of the addresses a Linux program may name; past it a call looks no further. */
const USER_SPACE = 2n ** 48n;

/** Thrown when the program reads input that is not there yet. */
const WAITING = Symbol("waiting for input");
/** Thrown after a call that printed much, to send it before more. */
const PAUSE = Symbol("much is printed");
/** Thrown by Linux's `exit`. */
const EXIT = Symbol("exit");
/** Thrown by the `ret` that has nothing to return to. */
const NOWHERE = Symbol("ret at the top level");
/** Thrown where the program goes on at an address without an instruction. */
const NO_INSTRUCTION = Symbol("no instruction");
/** What an address in the gap becomes: ASim refuses it as outside the memory. */
const OUTSIDE = 2 ** 52;

/** The bytes a load or store moves in one piece, by the name ASim has for its class. */
const SIZES: Record<string, (info: Decoded) => number> = {
  ldst: ({ z }) => 2 ** z,
  ldstp: ({ x }) => (x === 2 ? 8 : 4),
  ldr_literal: ({ x, z }) => (x === 1 || z === 0 ? 4 : 8),
};

/** What this machine stops and ASim does not, in words. */
class Fault {
  readonly message: string;
  constructor(message: string) {
    this.message = message;
  }
}

const hex = (n: number | bigint) => `0x${n.toString(16)}`;

/** Bytes to text, with every mark kept that is in them. */
const utf8 = () => new TextDecoder("utf-8", { ignoreBOM: true });

/** What to say of a call that is not there. */
const notThere = (number: number) =>
  `this calls Linux with the number ${number} in \`x8\`, and that call is not here; there are \`read\` (63), \`write\` (64), \`exit\` (93) and \`exit_group\` (94)`;

/** The machine's class, on ASim's as loaded. */
export function machineOn(SimTool: SimTool) {
  /** The program's memory, which refuses what may not be written and notes the rest. */
  class WatchedMemory extends SimTool.Memory {
    /** The bytes of the last write that started at each address; 0 for none. */
    writes = new Uint8Array(0);
    /** The end of the code, and of all that may only be read. */
    code = 0;
    writable = 0;
    /** The addresses of the instructions, if some are where the program may write. */
    instructions: ReadonlyMap<number, unknown> | undefined;

    /** Every store since this was last emptied, for one who watches the program's steps. */
    stores: Store[] | undefined;

    /** The number that stands at an address, with its sign; 0 outside the memory. */
    #at(address: number, size: number): bigint {
      const { memory } = this;
      if (!memory || address + size > memory.byteLength) return 0n;
      if (size === 8) return memory.getBigInt64(address, true);
      if (size === 4) return BigInt(memory.getInt32(address, true));
      return BigInt(size === 2 ? memory.getInt16(address, true) : memory.getInt8(address));
    }

    /** The stores since the last call, and what stands there now. */
    stored(): (Store & { after: bigint })[] {
      const stores = this.stores ?? [];
      this.stores = [];
      return stores.map((store) => ({ ...store, after: this.#at(store.address, store.size) }));
    }

    /** Stores what a call read; no cache counts it, as no instruction of the program wrote it. */
    fill(address: number, bytes: Uint8Array) {
      this.#check(address, bytes.length);
      for (const [i, byte] of bytes.entries()) {
        this.stores?.push({ address: address + i, size: 1, before: this.#at(address + i, 1) });
        this.memory?.setUint8(address + i, byte);
      }
      this.writes.fill(1, address, address + bytes.length);
    }

    #check(address: number, size: number) {
      const refuse = (at: number, what: string) => {
        throw new Fault(`address ${hex(at)} is in ${what}`);
      };
      const code = "the program's code, which nothing may write";
      if (address < this.writable)
        refuse(address, address < this.code ? code : "a section that is only read");
      // ASim would run on what it decoded there before.
      if (this.instructions)
        for (let at = address - (address % 4); at < address + size; at += 4)
          if (this.instructions.has(at)) refuse(at, code);
    }

    override write_bigint8(address: number, value: bigint) {
      this.#check(address, 1);
      const before = this.stores && this.#at(address, 1);
      super.write_bigint8(address, value);
      this.writes[address] = 1;
      this.stores?.push({ address, size: 1, before: before ?? 0n });
    }
    override write_bigint16(address: number, value: bigint) {
      this.#check(address, 2);
      const before = this.stores && this.#at(address, 2);
      super.write_bigint16(address, value);
      this.writes[address] = 2;
      this.stores?.push({ address, size: 2, before: before ?? 0n });
    }
    override write_bigint32(address: number, value: bigint) {
      this.#check(address, 4);
      const before = this.stores && this.#at(address, 4);
      super.write_bigint32(address, value);
      this.writes[address] = 4;
      this.stores?.push({ address, size: 4, before: before ?? 0n });
    }
    override write_bigint64(address: number, value: bigint) {
      this.#check(address, 8);
      const before = this.stores && this.#at(address, 8);
      super.write_bigint64(address, value);
      this.writes[address] = 8;
      this.stores?.push({ address, size: 8, before: before ?? 0n });
    }
  }

  return class Machine extends SimTool.ASim {
    /** What was found at the end where `.mverify` looks. */
    verified: Verified[] = [];

    #program: Program;
    /** The pieces printed, but for the last: `#text`, on `#stream`. */
    #printed: Printed[] = [];
    #stream: Printed["stream"] = "stdout";
    #text = "";
    /** Of each stream, what ends in a character cut between two calls of `write`. */
    #decoders = { stdout: utf8(), stderr: utf8() };
    /** The input not yet read, from `#inputAt` on, for the console and for `read` alike. */
    #input = new Uint8Array(0);
    #inputAt = 0;
    /** The second half of the console's last key, of a character with two units of UTF-16. */
    #half = "";
    #closed = false;
    #idle = 0;
    /** The instruction that waits for input. */
    #waiting: Decoded | undefined;
    /** The address of the instruction before the one that runs. */
    #before = 0;
    /** Where the stack starts; the gap before it starts at the program's end. */
    #stack: number;
    /** The last address outside the program and the stack. */
    #inGap = 0;
    /** The bytes the running load or store moves in one piece; 0 while an instruction is fetched. */
    #size = 0;

    constructor(program: Program) {
      super({ innerHTML: "" }, false);
      this.#program = program;
      const { code, image, sections, writable } = program;
      const memory = this.memory as WatchedMemory;
      memory.code = Math.max(0, ...sections.filter((s) => s.code).map((s) => s.end));
      memory.writable = writable;
      if ([...code.keys()].some((at) => at >= writable)) memory.instructions = code;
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
      // ASim decodes `svc` and does not run it; nothing else of what it does not run gets here.
      this.handlers["not_implemented"] = (tool, info) => (tool as this).#call(info);
      for (const name of ["ldst", "ldstp"])
        guard(name, (tool, info) => {
          const sp = tool.register_file[SP] ?? 0n;
          if (info.n === SP && sp & 15n)
            throw new Fault(
              `\`sp\` is ${hex(sp)}, no multiple of 16, and a processor loads and stores through no other`,
            );
        });
      for (const [name, sizeOf] of Object.entries(SIZES)) {
        const run = this.handlers[name];
        this.handlers[name] = (tool, info, display) => {
          (tool as this).#size = sizeOf(info);
          run?.(tool, info, display);
          (tool as this).#size = 0;
        };
      }
    }

    /** The place of an address in the memory, if what is loaded or stored there is all inside. */
    override va_to_phys(address: bigint): number {
      const at = Number(address);
      if (at + this.#size <= this.#program.image.length || at >= this.#stack) return at;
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

    /** Runs one instruction, and gives why the program stopped there, as `run` does. */
    step(): End | "input" | undefined {
      return this.run(0, 1);
    }

    /** What the program stored since this was last asked. The first call begins to note it. */
    stored() {
      return (this.memory as WatchedMemory).stored();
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

    /** The input that `run` waits for, all there was being read. */
    type(text: string) {
      this.#input = new TextEncoder().encode(text);
      this.#inputAt = 0;
      this.#half = "";
    }

    /** The input has ended: from now on the console reads 0, "no key", and `read` 0 bytes. */
    close() {
      this.#closed = true;
    }

    /** What the program printed since this was last asked. */
    printed(): Printed[] {
      this.#cut();
      const printed = this.#printed;
      this.#printed = [];
      return printed;
    }

    /**
     * Runs until `deadline` (of `performance.now()`) or until much is printed, and gives why
     * the program stopped, `"input"` if it waits for input (`type` or `close`, then run again),
     * or undefined if it still runs.
     */
    run(deadline: number, batch = BATCH): End | "input" | undefined {
      let at = this.pc;
      let before = BigInt(this.#before);
      try {
        if (this.#waiting) {
          const waiting = this.#waiting;
          this.#waiting = undefined;
          waiting.handler(this, waiting, false);
          before = at;
          if (batch === 1) {
            this.#before = Number(before);
            return undefined;
          }
        }
        for (;;) {
          for (let i = 0; i < batch; i++) {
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
        if (thrown === PAUSE) {
          this.#before = Number(at);
          return undefined;
        }
        const end = this.#stopped(thrown, Number(at), Number(before));
        // A character begun and never finished.
        if (end !== "input")
          for (const stream of ["stdout", "stderr"] as const)
            this.#print(stream, this.#decoders[stream].decode());
        return end;
      }
    }

    #stopped(thrown: unknown, at: number, before: number): End | "input" {
      const info = this.inst_decode[at / 4];
      if (thrown === WAITING) {
        this.#waiting = info;
        this.#before = before;
        return this.#closed ? { by: "input", at } : "input";
      }
      if (thrown === NOWHERE) return { by: "ret", at };
      if (thrown === EXIT)
        return { by: "exit", at, code: Number(BigInt.asUintN(8, this.register_file[0] ?? 0n)) };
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
        if (at < end)
          return `the ${this.#size} bytes from ${address} on pass the end of the program's memory, ${hex(end - 1)}`;
        return `${address} is outside the program's memory${end > 0 ? `, which ends at ${hex(end - 1)}` : ""}`;
      }
      return message;
    }

    // The console, and the calls of Linux.

    #print(stream: Printed["stream"], text: string) {
      if (stream !== this.#stream) this.#cut();
      this.#stream = stream;
      this.#text += text;
      this.#idle = 0;
    }

    /** Ends a piece. */
    #cut() {
      if (this.#text) this.#printed.push({ stream: this.#stream, text: this.#text });
      this.#text = "";
    }

    /** Whether there is input to read, false at its end; waits for it if there is none yet. */
    #ready(): boolean {
      if (this.#inputAt < this.#input.length) return true;
      if (!this.#closed || ++this.#idle > MAX_IDLE_READS) throw WAITING;
      return false;
    }

    override console_output(char: string) {
      this.#print("stdout", char);
    }

    /** The next key: a unit of UTF-16, as ASim's console takes and prints them. */
    override console_input(): string | undefined {
      let key = this.#half;
      if (!key) {
        if (!this.#ready()) return undefined;
        const lead = this.#input[this.#inputAt] ?? 0;
        const size = lead < 0xc0 ? 1 : lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : 4;
        key = utf8().decode(this.#input.subarray(this.#inputAt, this.#inputAt + size));
        this.#inputAt += size;
      }
      this.#half = key.slice(1);
      return key.charAt(0);
    }

    /**
     * `svc`: a call of Linux on arm64. Its number is in `w8` and its arguments start at `x0`,
     * which gets the result; the flags and the other registers stay as they are.
     */
    #call(info: Decoded) {
      const x = this.register_file;
      const number = Number(BigInt.asUintN(32, x[8] ?? 0n));
      if (number === CALLS.exit || number === CALLS.exit_group) {
        this.verify_memory();
        throw EXIT;
      }
      if (number !== CALLS.read && number !== CALLS.write)
        throw new Fault(Number(info.j) === MACOS_SVC ? MACOS : notThere(number));
      const [file, start, size] = [BigInt.asUintN(32, x[0] ?? 0n), x[1] ?? 0n, x[2] ?? 0n];
      let result = EBADF;
      if (number === CALLS.read && file === 0n) result = this.#read(start, size);
      if (number === CALLS.write && file === 1n) result = this.#write("stdout", start, size);
      if (number === CALLS.write && file === 2n) result = this.#write("stderr", start, size);
      x[0] = BigInt.asUintN(64, BigInt(result));
      this.pc += 4n;
      if (this.#text.length > MAX_PENDING) throw PAUSE;
    }

    /**
     * The bytes from `start` on that a call may use, `size` at most: up to the end of the
     * program or of the stack. None if `start` is outside them, or before `from`.
     */
    #room(start: bigint, size: bigint, from: number): number {
      const at = Number(start);
      const { length } = this.#program.image;
      const end = at < length ? length : at < this.#stack ? 0 : this.writes.length;
      return at < from ? 0 : Math.max(0, Math.min(end - at, Number(size)));
    }

    /** `read` of the input, which gives a line at a time, as a terminal does. */
    #read(start: bigint, size: bigint): number {
      if (start + size > USER_SPACE) return EFAULT;
      if (size === 0n || !this.#ready()) return 0;
      const memory = this.memory as WatchedMemory;
      const room = this.#room(start, size, memory.writable);
      if (room === 0) return EFAULT;
      const bytes = this.#input.subarray(this.#inputAt, this.#inputAt + room);
      this.#inputAt += bytes.length;
      memory.fill(Number(start), bytes);
      return bytes.length;
    }

    #write(stream: Printed["stream"], start: bigint, size: bigint): number {
      if (start + size > USER_SPACE) return EFAULT;
      if (size === 0n) return 0;
      const room = this.#room(start, size, 0);
      const { memory } = this.memory;
      if (room === 0 || !memory) return EFAULT;
      const bytes = new Uint8Array(memory.buffer, memory.byteOffset + Number(start), room);
      this.#print(stream, this.#decoders[stream].decode(bytes, { stream: true }));
      return room;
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
