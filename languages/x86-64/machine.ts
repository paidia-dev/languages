/**
 * Blink (blink.js, driven by blink.c) with one program in it, from its start to
 * its end. Each machine is an instance of the module of its own: Blink keeps its
 * state in globals, so programs that run at the same time never meet, and one
 * that crashes takes nothing with it.
 */
import { answered } from "./calls.ts";
import type { Program } from "./program.ts";

/** What Emscripten makes of Blink. */
export interface BlinkModule {
  FS: {
    writeFile(path: string, data: Uint8Array): void;
    chmod(path: string, mode: number): void;
    unlink(path: string): void;
  };
  TTY: { stream_ops: { read: TtyOperation; write: TtyOperation } };
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _load(
    count: number,
    args: number,
    answered: number,
    answers: number,
    ends: number,
    n: number,
  ): void;
  _stopped(): number;
  _slept(): void;
  _go(n: number): number;
  _registers(): number;
  _page(i: number): number;
  _sizes(i: number): number;
  _peek(address: number): number;
}
type TtyOperation = (
  /** The files `/dev/tty` and, for standard error, `/dev/tty1`. */
  stream: { fd: number; node: { name: string } },
  buffer: Uint8Array,
  offset: number,
  length: number,
) => number;
export type CreateBlink = (options: {
  terminal: { waits(): boolean };
  print(line: string): void;
  printErr(line: string): void;
  instantiateWasm(
    imports: WebAssembly.Imports,
    done: (instance: WebAssembly.Instance) => void,
  ): object;
}) => Promise<BlinkModule>;

/** What was printed at once. */
export interface Printed {
  stream: "stdout" | "stderr";
  bytes: Uint8Array;
}

/** Why a machine stopped, at the instruction `at`; `text` of blink.c's `enum End`. */
export type End =
  | { by: "exit"; status: number }
  /**
   * `trap` is Blink's reason; `fault` the address, which it was to write or not;
   * `from` the instruction before this one.
   */
  | { by: "fault"; at: number; from: number; trap: number; fault: number; write: boolean }
  /** A system call that is not answered here. */
  | { by: "call"; at: number; call: number }
  /** The address after the last instruction of a section. */
  | { by: "end"; at: number }
  /** A way of floating point that WebAssembly does not have. */
  | { by: "control"; at: number }
  /** An instruction on the registers mm0 to mm7. */
  | { by: "mmx"; at: number }
  /** The memory of the machine is full, or Blink gave up. */
  | { by: "crash"; at: number };

/** What a slice ends with: nothing yet, a wait for a line, a wait of milliseconds, or the end. */
export type Pause = undefined | "input" | { sleep: number } | End;

/** The registers, as blink.c lays them out. */
export interface Registers {
  /** In the order of their numbers: rax, rcx, rdx, rbx, rsp, rbp, rsi, rdi, r8 to r15. */
  general: bigint[];
  ip: bigint;
  flags: number;
  /** 32 bytes each, the lowest first. */
  vectors: Uint8Array[];
  /** The registers in use on the stack of the old floating-point unit, from its top. */
  stack: number[];
}

export const GENERAL = [
  ...["rax", "rcx", "rdx", "rbx", "rsp", "rbp", "rsi", "rdi"],
  ...["r8", "r9", "r10", "r11", "r12", "r13", "r14", "r15"],
];

/** A place the program wrote: its address, and how many bytes at once. */
export interface Written {
  address: number;
  size: number;
}

/** How much a program prints before its slice ends. */
const MAX_PRINTED = 1 << 20;
/** The instructions between two looks at the clock. */
const STRIDE = 100_000;
const PAGE = 4096;
/** The sections whose end blink.c looks for. */
const MAX_ENDS = 64;

/** The value of an 80-bit number, as a double. */
function extended(view: DataView, at: number): number {
  const mantissa = view.getBigUint64(at, true);
  const top = view.getUint16(at + 8, true);
  const sign = top & 0x8000 ? -1 : 1;
  const exponent = top & 0x7fff;
  if (exponent === 0x7fff)
    return mantissa << 1n && BigInt.asUintN(63, mantissa) !== 0n
      ? Number.NaN
      : sign * Number.POSITIVE_INFINITY;
  const power = exponent - 16383 - 63;
  // In two steps, as neither alone may leave the range.
  return (
    sign * Number(mantissa) * 2 ** Math.trunc(power / 2) * 2 ** (power - Math.trunc(power / 2))
  );
}

export class Machine {
  readonly #blink: BlinkModule;
  readonly #lines: Uint8Array[] = [];
  #closed = false;
  #printed: Printed[] = [];
  #size = 0;
  #end: End | undefined;
  /** The address the stack starts at, below which the program pushes. */
  top = 0n;

  static async create(
    make: CreateBlink,
    module: WebAssembly.Module,
    program: Program,
    args: string[] = [],
  ): Promise<Machine> {
    const terminal = { waits: () => false };
    const blink = await make({
      terminal,
      print: () => {},
      printErr: () => {},
      instantiateWasm: (imports, done) => {
        void WebAssembly.instantiate(module, imports).then(done);
        return {};
      },
    });
    const machine = new Machine(blink);
    terminal.waits = () => machine.#lines.length === 0 && !machine.#closed;
    machine.#start(program, args);
    return machine;
  }

  private constructor(blink: BlinkModule) {
    this.#blink = blink;
    const { stream_ops } = blink.TTY;
    stream_ops.read = (_stream, buffer, offset, length) => {
      const [line] = this.#lines;
      if (!line) return 0;
      const part = line.subarray(0, length);
      buffer.set(part, offset);
      if (part.length === line.length) this.#lines.shift();
      else this.#lines[0] = line.subarray(length);
      return part.length;
    };
    stream_ops.write = (stream, buffer, offset, length) => {
      this.#printed.push({
        stream: stream.node.name === "tty1" ? "stderr" : "stdout",
        bytes: new Uint8Array(buffer.subarray(offset, offset + length)),
      });
      this.#size += length;
      return length;
    };
  }

  #start({ file, sections }: Program, args: string[]): void {
    const blink = this.#blink;
    blink.FS.writeFile("/program", file);
    blink.FS.chmod("/program", 0o755);
    const put = (bytes: Uint8Array) => {
      const at = blink._malloc(bytes.length + 8);
      blink.HEAPU8.set(bytes, at);
      return at;
    };
    const strings = ["program", ...args].map((arg) => `${arg.replaceAll("\0", "")}\0`);
    // Code that runs over the end of a section goes on in the one right after it.
    const code = sections.filter((s) => s.code);
    const ends = code
      .map((s) => s.start + s.size)
      .filter((end) => !code.some((s) => s.start === end))
      .slice(0, MAX_ENDS);
    blink._load(
      strings.length,
      put(new TextEncoder().encode(strings.join(""))),
      put(answered),
      answered.length,
      put(new Uint8Array(new Float64Array(ends).buffer)),
      ends.length,
    );
    blink.FS.unlink("/program");
    this.top = this.registers().general[4] ?? 0n;
  }

  #stopped() {
    const { buffer } = this.#blink.HEAPU8;
    const at = this.#blink._stopped();
    const [address = 0, from = 0, fault = 0, call = 0, sleep = 0, count = 0, flagless = 0] =
      new Float64Array(buffer, at, 7);
    const [trap = 0, , write = 0, status = 0] = new Int32Array(buffer, at + 56, 4);
    return {
      at: address,
      from,
      fault,
      call,
      sleep,
      count,
      flagless,
      trap,
      write: write !== 0,
      status,
    };
  }

  /** Runs until `deadline`, or until the program ends or waits. */
  run(deadline: number): Pause {
    if (this.#end) return this.#end;
    let why = 0;
    do {
      try {
        why = this.#blink._go(STRIDE);
      } catch {
        // WebAssembly stopped it: this instance is of no use any more.
        this.#end = { by: "crash", at: this.#stopped().at };
        return this.#end;
      }
    } while (why === 0 && this.#size < MAX_PRINTED && performance.now() < deadline);
    if (why === 0) return undefined;
    if (why === 3) return "input";
    if (why === 4) return { sleep: this.#stopped().sleep };
    this.#end = this.#ended(why);
    return this.#end;
  }

  /** The end that blink.c gave the number `why`. */
  #ended(why: number): End {
    const { at, from, trap, fault, write, call, status } = this.#stopped();
    switch (why) {
      case 1:
        return { by: "exit", status };
      case 2:
        return { by: "fault", at, from, trap, fault, write };
      case 5:
        return { by: "call", at, call };
      case 6:
        return { by: "end", at };
      case 7:
        return { by: "control", at };
      default:
        return { by: "mmx", at };
    }
  }

  /** Gives the program a line of input. */
  type(line: string): void {
    const bytes = new TextEncoder().encode(line);
    if (bytes.length > 0) this.#lines.push(bytes);
  }
  /** Its input has ended. */
  close(): void {
    this.#closed = true;
  }
  /** Its sleep is over. */
  wake(): void {
    this.#blink._slept();
  }

  /** What it printed since the last call. */
  printed(): Printed[] {
    const all = this.#printed;
    this.#printed = [];
    this.#size = 0;
    return all;
  }

  /** How many instructions it ran. */
  get count(): number {
    return this.#stopped().count;
  }
  /** The first instruction that asked which exceptions floating point had; 0 for none. */
  get flagless(): number {
    return this.#stopped().flagless;
  }
  /** The address of the next instruction. */
  get ip(): number {
    return Number(this.registers().ip);
  }

  registers(): Registers {
    const { buffer } = this.#blink.HEAPU8;
    const view = new DataView(buffer, this.#blink._registers(), 144 + 512 + 128 + 8);
    const used = view.getUint32(784, true);
    return {
      general: GENERAL.map((_, i) => view.getBigUint64(8 * i, true)),
      ip: view.getBigUint64(128, true),
      flags: view.getUint32(136, true),
      vectors: GENERAL.map((_, i) => {
        const both = new Uint8Array(32);
        both.set(new Uint8Array(buffer, view.byteOffset + 144 + 16 * i, 16));
        both.set(new Uint8Array(buffer, view.byteOffset + 400 + 16 * i, 16), 16);
        return both;
      }),
      stack: Array.from({ length: 8 }, (_, i) => i)
        .filter((i) => used & (1 << i))
        .map((i) => extended(view, 656 + 16 * i)),
    };
  }

  /** The memory from `address` on, up to `size` bytes; shorter where the program has none. */
  read(address: number, size: number): Uint8Array {
    const found = new Uint8Array(size);
    let done = 0;
    while (done < size) {
      const at = address + done;
      const page = this.#blink._peek(at);
      if (page === 0) return found.slice(0, done);
      const part = Math.min(size - done, PAGE - (at % PAGE));
      found.set(this.#blink.HEAPU8.subarray(page, page + part), done);
      done += part;
    }
    return found;
  }

  /** Every place it wrote, by address. */
  written(): Written[] {
    const pages: { address: number; sizes: number }[] = [];
    for (let i = 0; i < 1024; i++) {
      const address = this.#blink._page(i);
      if (address >= 0) pages.push({ address, sizes: this.#blink._sizes(i) });
    }
    pages.sort((a, b) => a.address - b.address);
    return pages.flatMap(({ address, sizes }) => {
      const found: Written[] = [];
      this.#blink.HEAPU8.subarray(sizes, sizes + PAGE).forEach((size, i) => {
        if (size > 0) found.push({ address: address + i, size });
      });
      return found;
    });
  }
}
