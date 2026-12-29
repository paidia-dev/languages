/**
 * Blink (blink.js, driven by blink.c) with one program in it, from its start to
 * its end. Each machine is an instance of the module of its own: Blink keeps its
 * state in globals, so programs that run at the same time never meet, and one
 * that crashes takes nothing with it.
 */
import { answered } from "./calls.ts";
import type { Store } from "../steps-memory.ts";
import type { Program } from "./program.ts";

/** A file, a directory or a link of Emscripten's files in memory. */
interface Node {
  mode: number;
  /** The size of a file. */
  usedBytes?: number;
  /** Of a directory: what is in it, by name. */
  contents?: Record<string, Node> | Uint8Array;
}
interface Stream {
  node: Node;
  position: number;
  flags: number;
}
/** Emscripten's files; its own code calls these functions by their names here. */
interface Files {
  root: Node;
  streams: (Stream | null | undefined)[];
  ErrnoError: new (code: number) => Error;
  isDir(mode: number): boolean;
  isFile(mode: number): boolean;
  writeFile(path: string, data: Uint8Array): void;
  chmod(path: string, mode: number): void;
  unlink(path: string): void;
  createNode(parent: Node, name: string, mode: number, device: number): Node;
  doTruncate(stream: Stream | null, node: Node, length: number): void;
  write(
    stream: Stream,
    buffer: Uint8Array,
    offset: number,
    length: number,
    position?: number,
    canOwn?: boolean,
  ): number;
}

/** What Emscripten makes of Blink. */
export interface BlinkModule {
  FS: Files;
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
  _stored(): number;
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

const ACCESSES = ["read", "write", "unaligned"] as const;
type Access = (typeof ACCESSES)[number];

/** Why a machine stopped, at the instruction `at`; `text` of blink.c's `enum End`. */
export type End =
  | { by: "exit"; status: number }
  /**
   * `trap` is Blink's reason; `fault` the address; `access` whether it was to
   * read or to write there, or could not since the address is not aligned; `from`
   * the instruction before this one.
   */
  | { by: "fault"; at: number; from: number; trap: number; fault: bigint; access: Access }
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
/** What is kept of it: far more than `execute.ts` lets a program print. */
const MAX_HELD = 1 << 27;
/** The instructions between two looks at the clock; fewer where one is more work. */
const STRIDE = 100_000;
/** What a program's files may hold, each counted with `NODE` bytes more. */
const MAX_FILES = 64 << 20;
const NODE = 4096;
/** Emscripten's numbers: the error of a disk that is full, and the flag of a file that is added to. */
const ENOSPC = 51;
const O_APPEND = 1024;
const PAGE = 4096;
/** The last writes that blink.c keeps. */
const MAX_STORED = 8;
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

/** Keeps the files of a program below `MAX_FILES`: a write past it finds the disk full. */
function limitFiles(FS: Files): void {
  let held = 0;
  /** What the files hold now, also those that are open and have no name any more. */
  const count = () => {
    const nodes = new Set([FS.root, ...FS.streams.flatMap((s) => (s ? [s.node] : []))]);
    let bytes = 0;
    // A set is walked to its end, also over what is added on the way.
    for (const node of nodes) {
      bytes += NODE + (node.usedBytes ?? 0);
      if (FS.isDir(node.mode))
        for (const inner of Object.values(node.contents ?? {})) nodes.add(inner);
    }
    return bytes;
  };
  const grow = (bytes: number) => {
    if (bytes <= 0) return;
    if (held + bytes > MAX_FILES) held = count();
    if (held + bytes > MAX_FILES) throw new FS.ErrnoError(ENOSPC);
    held += bytes;
  };
  const { createNode, doTruncate, write } = FS;
  FS.createNode = (...all) => {
    grow(NODE);
    return createNode(...all);
  };
  FS.doTruncate = (stream, node, length) => {
    grow(length - (node.usedBytes ?? 0));
    doTruncate(stream, node, length);
  };
  FS.write = (stream, buffer, offset, length, position, canOwn) => {
    const { node, flags } = stream;
    if (FS.isFile(node.mode)) {
      const size = node.usedBytes ?? 0;
      grow((flags & O_APPEND ? size : (position ?? stream.position)) + length - size);
    }
    return write(stream, buffer, offset, length, position, canOwn);
  };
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
      if (this.#size < MAX_HELD)
        this.#printed.push({
          stream: stream.node.name === "tty1" ? "stderr" : "stdout",
          bytes: new Uint8Array(buffer.subarray(offset, offset + length)),
        });
      this.#size += length;
      return length;
    };
    limitFiles(blink.FS);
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
    const [address = 0, from = 0, , call = 0, sleep = 0, count = 0, flagless = 0, more = 0] =
      new Float64Array(buffer, at, 8);
    // An address in full, which may be no place in memory.
    const [fault = 0n] = new BigUint64Array(buffer, at + 16, 1);
    const [trap = 0, , access = 0, status = 0] = new Int32Array(buffer, at + 64, 4);
    return {
      at: address,
      from,
      fault,
      call,
      sleep,
      count,
      flagless,
      unkept: more !== 0,
      trap,
      access: ACCESSES[access] ?? "read",
      status,
    };
  }

  /** Runs until `deadline`, or until the program ends or waits; `stride` instructions at least. */
  run(deadline: number, stride = STRIDE): Pause {
    if (this.#end) return this.#end;
    let why = 0;
    do {
      try {
        why = this.#blink._go(stride);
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
    const { at, from, trap, fault, access, call, status } = this.#stopped();
    switch (why) {
      case 1:
        return { by: "exit", status };
      case 2:
        return { by: "fault", at, from, trap, fault, access };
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

  /** The last writes since this was last asked. */
  stored(): Store[] {
    const { buffer } = this.#blink.HEAPU8;
    const found = new Float64Array(buffer, this.#blink._stored(), 3 * (MAX_STORED + 1));
    const stores: Store[] = [];
    for (let i = 0; (found[i + 1] ?? 0) > 0; i += 3)
      stores.push({ address: found[i] ?? 0, size: found[i + 1] ?? 0, each: found[i + 2] ?? 1 });
    return stores;
  }

  /** Whether it wrote to more pages than `written` knows: to more than 4 MiB. */
  get unkept(): boolean {
    return this.#stopped().unkept;
  }

  /** The places it wrote, by address. */
  written(): Written[] {
    const pages: { address: number; sizes: number }[] = [];
    for (let i = 0; ; i++) {
      const address = this.#blink._page(i);
      if (address < 0) break;
      pages.push({ address, sizes: this.#blink._sizes(i) });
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
