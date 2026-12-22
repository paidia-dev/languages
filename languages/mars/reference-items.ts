/**
 * What reference.ts compares: for RV32, RV64 and MIPS, an item for each form of each instruction,
 * the inputs it runs on, and the program that runs the items; and lines of data.
 */
import type { Dialect } from "./dialect.ts";
import type { Simulator } from "./simulator.ts";

export interface Item {
  text: string;
  /** Which inputs it runs on. */
  kind: string;
  /** What stands before and after it; `LAB` in all three is a label of its own. */
  pre?: string;
  post?: string;
  /** LLVM has another meaning for it, or none: QEMU runs only the words that are made here. */
  own?: true;
}

export interface Machine {
  title: string;
  /** The inputs of an item, and the bytes it writes for each. */
  cases: number;
  row: number;
  inputs: Record<string, Uint8Array>;
  /** The arguments of `llvm-mc`, and the emulator with its own. */
  assembler: string[];
  emulator: string[];
  /** Whether the words run with delay slots only. */
  delays: boolean;
  items(simulator: Simulator): Item[];
  name(item: Item): string;
  /** The program for the simulator, for LLVM, or from words; `lines` are those of each item. */
  program(
    items: Item[],
    by: "here" | "there" | number[],
    delayed: boolean,
  ): { text: string; lines: [after: number, to: number][] };
  /** Makes equal in what an item wrote what processors may do differently. */
  level?(item: Item, out: Uint8Array): void;
  /** The first case that differs, for a message. */
  first(own?: Uint8Array, other?: Uint8Array): string;
}

/** Numbers that are the same each time. */
function random(seed: number) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return state / 0x80000000;
  };
  return {
    next,
    pick: <T>(all: T[]): T => all[Math.floor(next() * all.length)] as T,
    bits: (count: number) => {
      let value = 0n;
      for (let i = 0; i < count; i += 16)
        value = (value << 16n) | BigInt(Math.floor(next() * 65536));
      return value;
    },
  };
}

const view = new DataView(new ArrayBuffer(8));
const single = (value: number) => {
  view.setFloat32(0, value);
  return BigInt(view.getUint32(0));
};
const double = (value: number) => {
  view.setFloat64(0, value);
  return view.getBigUint64(0);
};

const INTEGERS = [
  0n,
  1n,
  2n,
  3n,
  31n,
  32n,
  33n,
  63n,
  64n,
  0x7fn,
  0x80n,
  0xffn,
  0x7fffn,
  0x8000n,
  0xffffn,
  0x7fffffffn,
  0x80000000n,
  0x80000001n,
  0xffffffffn,
  0x100000000n,
  0x7fffffffffffffffn,
  0x8000000000000000n,
  0x8000000000000001n,
  0xffffffffffffffffn,
  0xfffffffffffffffen,
  0xffffffff80000000n,
  0xffffffff7fffffffn,
  0x0123456789abcdefn,
];
/** Sums of these with small constants do not overflow, as MARS's `add` checks. */
const SMALL = [
  0n,
  1n,
  2n,
  3n,
  7n,
  100n,
  1000n,
  65535n,
  0xffffffffn,
  0xfffffffen,
  0xffffff9cn,
  0xffff0000n,
  0x3fffffffn,
  0xc0000000n,
];
const NUMBERS = [
  0,
  -0,
  1,
  -1,
  0.5,
  -0.5,
  1.5,
  2.5,
  -2.5,
  3.5,
  3,
  0.1,
  1e10,
  -1e10,
  2147483647,
  2147483648,
  -2147483648,
  -2147483649,
  4294967295,
  4294967296,
  2 ** 63,
  -(2 ** 63),
  2 ** 64,
  1e30,
  -1e30,
  1e-30,
  Number.POSITIVE_INFINITY,
  Number.NEGATIVE_INFINITY,
  0.99999,
  -0.99999,
  0.49999999999999994,
  0.49999997,
];
const SINGLES = [
  ...NUMBERS.map(single),
  1n,
  0x807fffffn,
  0x7fffffn,
  0x800000n,
  0x7f7fffffn,
  0xff7fffffn,
  0x7fc00000n,
  0x3f7fffffn,
  0x4effffffn,
];
const DOUBLES = [
  ...NUMBERS.map(double),
  1n,
  0x800fffffffffffffn,
  0xfffffffffffffn,
  0x10000000000000n,
  0x7fefffffffffffffn,
  0xffefffffffffffffn,
  0x7ff8000000000000n,
  ...[
    4294967295.5, 2147483647.5, 2147483646.5, -2147483648.5, 3.4028235677973366e38,
    1.401298464324817e-45, 7e-46,
  ].map(double),
  0x3ff0000010000000n,
  0x3ff0000030000000n,
];
/** Products of these fit in 32 bits, with a sign and without one: MARS's `mulo` and `mulou` check. */
const FACTORS = {
  o: [0n, 1n, 2n, 7n, 100n, 32767n, 0xffffffffn, 0xffff8000n],
  p: [0n, 1n, 7n, 100n, 1000n, 65535n],
};
/** Signalling, and with a payload: MIPS leaves what comes of them to the processor. */
const NANS = {
  single: [0x7f800001n, 0xffc00001n],
  double: [0x7ff0000000000001n, 0xfff8000000000001n],
};

const bytesOf = (values: bigint[], size: 4 | 8) => {
  const bytes = new DataView(new ArrayBuffer(values.length * size));
  values.forEach((value, i) => {
    if (size === 8) bytes.setBigUint64(8 * i, value, true);
    else bytes.setUint32(4 * i, Number(value), true);
  });
  return new Uint8Array(bytes.buffer);
};

/** The data of a program: the inputs, which the simulator gets by itself, and room. */
function data(machine: Machine, there: boolean): string {
  const inputs = Object.entries(machine.inputs).map(([label, bytes]) => {
    if (!there) return `.align 3\n${label}: .space ${bytes.length}`;
    const words = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
    const lines = Array.from({ length: Math.ceil(words.length / 16) }, (_, i) =>
      Array.from(words.subarray(16 * i, 16 * (i + 1)), (word) => `0x${word.toString(16)}`).join(),
    );
    return `.align 3\n${label}:\n.4byte ${lines.join("\n.4byte ")}`;
  });
  return [
    ".data",
    "buf: .space 70032",
    ...inputs,
    // The system calls for a write and for the end, which MARS numbers in its own way.
    `.align 2\ncalls: .word ${there ? "4004, 4001" : "15, 17"}`,
    `out: .space ${machine.cases * machine.row}`,
    ".text",
    ".globl main",
    "main:",
  ].join("\n");
}

const count = (text: string) => text.split("\n").length;

function build(
  machine: Machine,
  items: Item[],
  by: "here" | "there" | number[],
  parts: {
    head?: string;
    before(item: Item, label: string): string;
    after(label: string): string;
    end: string;
    change?(text: string): string;
  },
) {
  let text = `${parts.head ?? ""}${data(machine, by !== "here")}\n`;
  const lines: [number, number][] = [];
  if (typeof by !== "string") {
    text += by.map((word) => `.4byte 0x${word.toString(16)}`).join("\n");
    return { text: `${text}\n`, lines };
  }
  const change = parts.change ?? ((same: string) => same);
  items.forEach((item, i) => {
    text += `${parts.before(item, `L${i}`)}\n`;
    const own = change(
      [item.pre, item.text, item.post].filter((part) => part !== undefined).join("\n"),
    ).replaceAll("LAB", `X${i}`);
    const after = count(text) - 1;
    text += `${own}\n`;
    lines.push([after, count(text) - 1]);
    text += `${change(parts.after(`L${i}`))}\n`;
  });
  return { text: `${text}${parts.end}\n`, lines };
}

/** The first of `row` bytes that differ, with their number. */
const firstOf = (row: number) => (own?: Uint8Array, other?: Uint8Array) => {
  const hex = (bytes: Uint8Array | undefined, at: number) =>
    bytes ? Buffer.from(bytes.subarray(at, at + row)).toString("hex") : "nothing";
  for (let at = 0; at < (own?.length ?? 0); at += row)
    if (hex(own, at) !== hex(other, at))
      return `case ${at / row}: here ${hex(own, at)}, there ${hex(other, at)}`;
  return "the same";
};

/** What an item cannot show: these end or wait, or give the time. behaviour is check.ts's. */
const NOT_HERE =
  /^(ecall|ebreak|wfi|uret|fence(\.i)?|rd(cycle|time|instret)h?|syscall|break|wait|eret|mfc0|mtc0|sync|pref|t(eq|ge|lt|ne)i?u?)$/;

const nameOf = (text: string) => /^\S+/.exec(text)?.[0] ?? "";

/** Fails if an instruction has no item. */
function complete(items: Item[], forms: string[]): Item[] {
  const seen = new Set(
    items.flatMap(({ text, pre, post }) => `${text}\n${pre}\n${post}`.split("\n").map(nameOf)),
  );
  const missing = new Set(
    forms.map(nameOf).filter((name) => !seen.has(name) && !NOT_HERE.test(name)),
  );
  if (missing.size > 0) throw new Error(`no item for ${[...missing].join(", ")}`);
  return items;
}

// ---- RISC-V

const RV_CASES = 400;

/** A case: three whole numbers, four floating-point ones and a rounding mode, 8 bytes each. */
function riscvInputs(): Record<string, Uint8Array> {
  const { next, pick, bits } = random(7);
  const box = (value: bigint) => 0xffffffff00000000n | value;
  // The last two are no single-precision numbers, for want of ones above them.
  const singles = [...[...SINGLES, ...NANS.single].map(box), 0x3f800000n, 0x123456783f800000n];
  const doubles = [...DOUBLES, ...NANS.double, double(2 ** 53)];
  const all = (float: () => bigint, sign: bigint) =>
    Array.from({ length: RV_CASES }, () => {
      const whole = () => (next() < 0.8 ? pick(INTEGERS) : bits(64));
      const a = float();
      let b = float();
      // Sums that cancel.
      if (next() < 0.15) b = a ^ sign;
      else if (next() < 0.1) b = BigInt.asUintN(64, a + 1n);
      return [
        whole(),
        whole(),
        whole(),
        a,
        b,
        float(),
        float(),
        BigInt(Math.floor(next() * 5)) << 5n,
      ];
    }).flat();
  return {
    in_s: bytesOf(
      all(() => (next() < 0.75 ? pick(singles) : box(bits(32))), 1n << 31n),
      8,
    ),
    in_d: bytesOf(
      all(() => (next() < 0.75 ? pick(doubles) : bits(64)), 1n << 63n),
      8,
    ),
  };
}

function riscvItems(simulator: Simulator, is64: boolean): Item[] {
  simulator.initializeRISCV();
  simulator.setIs64Bit(is64);
  const forms = Array.from(simulator.getInstructionSet(), ({ example }) =>
    example.trim().replace(/\s+/g, " "),
  );
  const items: Item[] = [];
  const add = (text: string, more: Partial<Item> = {}) => items.push({ text, kind: "s", ...more });
  const [store, load] = is64 ? ["sd", "ld"] : ["sw", "lw"];
  const place = `la s3, buf\n${store} t2, 0(s3)`;

  for (const form of forms) {
    const name = nameOf(form);
    // These have items of their own below.
    if (
      NOT_HERE.test(name) ||
      /^(csr|jal|j$|jr$|call$|tail$|ret$|auipc$|b(eq|ne|lt|ge|gt|le)|b$|lr\.|sc\.|amo|la$|f[rs](csr|sr|rm|flags)i?$|fssr$)/.test(
        name,
      ) ||
      /^f?[ls][bhwd]u?$/.test(name) ||
      form.includes("%")
    )
      continue;
    const kind = /\.d(\.|$)/.test(name) && name !== "fcvt.d.s" ? "d" : "s";
    if (/, ?dyn$/.test(form))
      for (const mode of ["dyn", "rne", "rtz", "rdn", "rup", "rmm"])
        add(form.replace(/dyn$/, mode), { kind });
    else if (/,(10|33|-100|100000|10000000|1000000000000000)$/.test(form)) {
      const wide = is64 && !/^(s[lr][la]iw|roriw)$/.test(name);
      const values = /^(s[lr][la]i|rori|b(clr|ext|inv|set)i)/.test(name)
        ? wide
          ? [0, 1, 31, 32, 33, 63]
          : [0, 1, 15, 31]
        : name === "lui"
          ? [0, 1, 0x7ffff, 0x80000, 0xfffff]
          : name === "li"
            ? [
                ...[0, -1, 2047, 2048, -2048, -2049, 0xfff, 0x1000, 0x12345fff, 0x12345800],
                ...[2147483647, -2147483648, "0x80000000", "0xffffffff"],
                ...(is64
                  ? [
                      "0x100000000",
                      "0x7fffffffffffffff",
                      "-0x8000000000000000",
                      "0x123456789abcdef0",
                      "0xfffffffffffff800",
                      "0x7ffffffff",
                      "4294967295",
                      "0x8000000000000000",
                    ]
                  : []),
              ]
            : [0, 1, -1, 2047, -2048];
      for (const value of values) {
        const text = form.replace(/[^,]*$/, String(value));
        if (!items.some((item) => item.text === text)) add(text, { kind });
      }
    } else add(form, { kind });
  }

  // Branches and jumps.
  for (const name of ["beq", "bne", "blt", "bge", "bltu", "bgeu", "bgt", "ble", "bgtu", "bleu"])
    add(`${name} t2, t3, LAB`, { pre: "li t1, 7", post: "li t1, 9\nLAB:" });
  for (const name of ["beqz", "bnez", "bltz", "bgez", "bgtz", "blez"])
    add(`${name} t2, LAB`, { pre: "li t1, 7", post: "li t1, 9\nLAB:" });
  for (const text of ["j LAB", "b LAB", "jal zero, LAB"])
    add(text, { pre: "li t1, 7", post: "li t1, 9\nLAB:" });
  // The address after the jump is that of its label.
  for (const text of ["jal LAB", "jal t1, LAB", "call LAB"])
    add(text, {
      pre: text.includes("t1") ? "la t4, LABb" : "la t4, LABb\nmv t1, zero",
      post: `LABb:\nli t5, 9\nLAB:\nsub t1, ${text.includes("t1") ? "t1" : "ra"}, t4`,
    });
  for (const text of ["jalr t4", "jalr t4, 0", "jalr ra, t4, 0", "jr t4", "jr t4, 0"])
    add(text, { pre: "la t4, LAB\nli t1, 7", post: "li t1, 9\nLAB:" });
  // It leaves an address in t1, its own.
  add("tail LAB", { pre: "auipc t4, 0", post: "li t1, 9\nLAB:\nsub t1, t1, t4" });
  add("jalr t1, t4, -4", { pre: "la t4, LAB", post: "li t2, 9\nLABb:\nnop\nLAB:\nmv t1, t2" });
  add("ret", { pre: "la ra, LAB\nli t1, 7", post: "li t1, 9\nLAB:" });
  add("auipc t1, 1", { pre: "auipc t4, 0", post: "sub t1, t1, t4" });

  // Loads and stores, at each place in a word, and in each way to say an address.
  const sizes: Record<string, number> = { b: 1, h: 2, w: 4, d: 8 };
  for (const name of ["lb", "lbu", "lh", "lhu", "lw", ...(is64 ? ["lwu", "ld"] : [])]) {
    const size = sizes[name[1] ?? ""] ?? 1;
    const pre = `la s3, buf\n${store} t2, 0(s3)\n${store} t3, ${is64 ? 8 : 4}(s3)`;
    for (let at = 0; at < 8; at += size) add(`${name} t1, ${at}(s3)`, { pre });
    // RARS has no other way to write this one.
    if (name === "lwu") continue;
    add(`${name} t1, (s3)`, { pre });
    add(`${name} t1, -8(s4)`, { pre: `${pre}\naddi s4, s3, 8` });
    add(`${name} t1, buf`, { pre });
    add(`${name} t1, %lo(buf)(s4)`, { pre: `${pre}\nlui s4, %hi(buf)` });
    // The address of `buf`: LLVM takes no number for a label here.
    add(`${name} t1, 0x10010000`, { pre, own: true });
  }
  for (const name of ["sb", "sh", "sw", ...(is64 ? ["sd"] : [])]) {
    const size = sizes[name[1] ?? ""] ?? 1;
    const post = `${load} t1, 0(s3)`;
    for (let at = 0; at < (is64 ? 8 : 4); at += size)
      add(`${name} t3, ${at}(s3)`, { pre: place, post });
    // Nor this one.
    if (name === "sd") continue;
    add(`${name} t3, (s3)`, { pre: place, post });
    add(`${name} t3, buf, t4`, { pre: place, post });
    add(`${name} t3, %lo(buf)(s4)`, { pre: `${place}\nlui s4, %hi(buf)`, post });
    add(`${name} t3, 0x10010000, t4`, { pre: place, post, own: true });
  }
  const double = "la s3, buf\nfsd f2, 0(s3)";
  const back = "fld f1, 0(s3)";
  for (const [name, at] of [
    ["flw", 0],
    ["flw", 4],
    ["fld", 0],
  ] as const)
    add(`${name} f1, ${at}(s3)`, { pre: double, kind: "d" });
  for (const name of ["flw", "fld"]) add(`${name} f1, buf, t4`, { pre: double, kind: "d" });
  for (const name of ["fsw", "fsd"]) {
    add(`${name} f3, 0(s3)`, { pre: double, post: back, kind: "d" });
    add(`${name} f3, buf, t4`, { pre: double, post: back, kind: "d" });
  }
  add("la t1, buf");
  add("addi t1, t4, %lo(buf)", { pre: "lui t4, %hi(buf)" });

  // Atomic ones: what was there, and what is there now.
  for (const name of forms.map(nameOf).filter((one) => one.startsWith("amo")))
    add(`${name} t1, t3, (s3)`, {
      pre: place,
      post: `${load} t4, 0(s3)\n${is64 ? "fmv.d.x" : "fmv.s.x"} f1, t4`,
    });
  for (const size of is64 ? ["w", "d"] : ["w"]) {
    const post = `${load} t5, 0(s3)\nadd t1, t1, t5`;
    add(`sc.${size} t1, t3, (s3)`, {
      pre: `${place}\nlr.${size} t4, (s3)`,
      post: `${post}\nxor t1, t1, t4`,
    });
    add(`sc.${size} t1, t3, (s3)`, { pre: `${place}\nmv t4, zero`, post });
  }

  for (const csr of ["fcsr", "frm", "fflags"])
    for (const name of ["csrrw", "csrrs", "csrrc"]) {
      add(`${name} t1, ${csr}, t2`);
      add(`${name}i t1, ${csr}, 5`);
    }
  for (const text of [
    "frcsr t1",
    "frsr t1",
    "fscsr t1, t2",
    "fscsr t2",
    "fssr t1, t2",
    "fssr t2",
    "frrm t1",
    "fsrm t1, t2",
    "fsrm t2",
    "frflags t1",
    "fsflags t1, t2",
    "fsflags t2",
    "csrr t1, fcsr",
    "csrwi fcsr, 9",
    "csrsi fcsr, 9",
    "csrci fcsr, 9",
    "fsrmi t1, 3",
    "fsrmi 3",
    "fsflagsi t1, 9",
    "fsflagsi 9",
    ...["csrw frm, t2", "csrs fflags, t2", "csrc fcsr, t2"],
    // RARS's own way; LLVM has the register last.
    ...["csrw t2, fcsr", "csrs t2, fcsr", "csrc t2, fcsr"],
  ])
    add(text, /^csr[wsc] t2/.test(text) ? { own: true } : {});
  return complete(items, forms);
}

export const riscvMachine = (width: 32 | 64): Machine => {
  const is64 = width === 64;
  const [store, load] = is64 ? ["sd", "ld"] : ["sw", "lw"];
  const row = 24;
  const machine: Machine = {
    title: `RV${width}`,
    cases: RV_CASES,
    row,
    inputs: riscvInputs(),
    assembler: [
      `-triple=riscv${width}`,
      "-mattr=+m,+a,+f,+d,+zba,+zbb,+zbs,+zicsr,+zifencei,-relax,-c",
    ],
    emulator: [`qemu-riscv${width}`, "-cpu", "max"],
    delays: false,
    items: (simulator) => riscvItems(simulator, is64),
    name: ({ text, pre }) => `rv${width} ${text}${pre ? ` after ${pre.split("\n").pop()}` : ""}`,
    first: firstOf(row),
    program: (items, by) =>
      build(machine, items, by, {
        head: is64 && by === "here" ? '.attribute arch, "rv64gc"\n' : "",
        before: ({ kind }, label) =>
          [
            `la s0, in_${kind}`,
            "la s1, out",
            `li s2, ${RV_CASES}`,
            `${label}:`,
            ...[1, 2, 3].map((n) => `${load} t${n}, ${8 * (n - 1)}(s0)`),
            ...[1, 2, 3, 4].map((n) => `fld f${n}, ${16 + 8 * n}(s0)`),
            "lw t0, 56(s0)",
            "fscsr t0",
          ].join("\n"),
        after: (label) =>
          [
            "frcsr t0",
            `${store} t1, 0(s1)`,
            "fsd f1, 8(s1)",
            "sw t0, 16(s1)",
            "addi s0, s0, 64",
            `addi s1, s1, ${row}`,
            "addi s2, s2, -1",
            `bnez s2, ${label}`,
            "li a7, 64",
            "li a0, 1",
            "la a1, out",
            `li a2, ${RV_CASES * row}`,
            "ecall",
          ].join("\n"),
        end: "li a7, 93\nli a0, 0\necall",
      }),
  };
  return machine;
};

// ---- MIPS

const MIPS_CASES = 400;
/** The words of a case: five whole numbers, the control register, two unused, eight for `$f0` on. */
const MIPS_CASE = 16;
/** The words an item writes: `$t1`, hi, lo, the flags and `$f0` to `$f3`. */
const MIPS_ROW = 8;

function mipsInputs(): Record<string, Uint8Array> {
  const { next, pick, bits } = random(11);
  const whole = INTEGERS.map((value) => BigInt.asUintN(32, value));
  const inputs = (kind: string): bigint[] =>
    Array.from({ length: MIPS_CASES }, () => {
      const number = () => {
        if (kind === "o" || kind === "p") return pick(FACTORS[kind]);
        if (kind === "n" || kind === "z") return pick(SMALL);
        return next() < 0.8 ? pick(whole) : bits(32);
      };
      const words = [number(), number(), number(), number(), number()];
      // Not divided by 0.
      if (kind === "z") for (const at of [1, 2]) words[at] ||= 7n;
      const flags = bits(16);
      words.push(((flags & 1n) << 23n) | (((flags >> 1n) & 127n) << 25n), 0n, 0n);
      if (kind === "d") {
        const float = () => (next() < 0.75 ? pick(DOUBLES) : bits(64));
        const [a, b, d] = [float(), float(), float()];
        const c = next() < 0.15 ? b ^ (1n << 63n) : float();
        for (const value of [a, b, c, d]) words.push(value & 0xffffffffn, value >> 32n);
      } else {
        const floats = Array.from({ length: 8 }, () => (next() < 0.75 ? pick(SINGLES) : bits(32)));
        if (next() < 0.15) floats[3] = (floats[1] ?? 0n) ^ (1n << 31n);
        words.push(...floats);
      }
      return words;
    }).flat();
  return Object.fromEntries(
    ["i", "n", "o", "p", "z", "d"].map((kind) => [`in_${kind}`, bytesOf(inputs(kind), 4)]),
  );
}

function mipsItems(simulator: Simulator): Item[] {
  simulator.initializeMIPS();
  const forms = Array.from(simulator.getInstructionSet(), ({ example }) =>
    example.trim().replace(/\s+/g, " "),
  );
  const items: Item[] = [];
  const add = (text: string, kind: string, more: Partial<Item> = {}) =>
    items.push({ text, kind, ...more });

  const signed = [0, 1, -1, 100, -100, 32767, -32768];
  const unsigned = [0, 1, 0x7fff, 0x8000, 0xffff];
  const large = [
    ...[100000, -100000, 32768, 65535, 65536, -32769, 2147483647, -2147483648, 305419896],
    ...["0x80000000", "0xffffffff", "0xffff0000"],
  ];
  const BASE = 0x10010000;
  /** An address beyond 16 bits from `buf`. */
  const FAR = 70000;

  const memory = (form: string, name: string) => {
    const stores = /^(s|us)/.test(name);
    const pair = /^[ls]d$/.test(name);
    const kind = /dc1$|\.d$/.test(name) ? "d" : "i";
    const post = stores
      ? "lw $t4, 0($t5)\nlw $t6, 4($t5)\nmthi $t4\nmtlo $t6"
      : name === "ld"
        ? "mthi $t2"
        : "";
    const places = form.includes("%")
      ? // MARS takes no sum there.
        [0]
      : /^([ls]w[lr]|u\w+|[ls]bu?)$/.test(name)
        ? [0, 1, 2, 3]
        : /^[ls]hu?$/.test(name)
          ? [0, 2]
          : [0];
    for (const at of places) {
      let text = form;
      let where = "buf";
      let register = "";
      if (form.includes("label+100000(")) {
        text = form.replace("label+100000", `buf+${FAR}`);
        register = `li $t2, ${at - FAR}`;
      } else if (form.includes("label+100000")) {
        text = form.replace("label+100000", `buf+${FAR + at}`);
        where = `buf+${FAR}`;
      } else if (/%lo\(label\)\(/.test(form)) {
        // A double is in two registers, the first with an even number, which this example forgets.
        text = form.replace("label", "buf").replace(/dc1 \$f1,/, "dc1 $f2,");
        register = `lui $t2, %hi(buf)`;
      } else if (form.includes("label(")) {
        text = form.replace("label", "buf");
        register = `li $t2, ${at}`;
      } else if (form.includes("label")) text = form.replace("label", at ? `buf+${at}` : "buf");
      else if (/,-?100\(/.test(form))
        register = `la $t2, buf+${at}\naddiu $t2, $t2, ${form.includes("-100") ? 100 : -100}`;
      else if (form.includes(",100000(")) register = `li $t2, ${BASE + at - 100000}`;
      else if (/,(-?100|100000)$/.test(form)) {
        // An address alone: one of 16 bits is outside the data.
        if (!form.endsWith("100000")) return;
        text = form.replace(/100000$/, String(BASE + at));
      } else register = `li $t2, ${BASE + at}`;
      const pre = [
        `la $t5, ${where}`,
        "sw $t2, 0($t5)",
        "sw $t3, 4($t5)",
        "sw $t2, 8($t5)",
        register,
      ];
      if (name === "sc") pre.push("ll $t7, 0($t5)");
      // It writes `$t2` or needs it.
      if (pair && text.includes("($t2)")) {
        text = text.replace("($t2)", "($t7)");
        pre.push("move $t7, $t2");
      }
      add(text, kind, {
        pre: pre.filter(Boolean).join("\n"),
        ...(post ? { post } : {}),
        // LLVM writes nothing for `ld $t1, label`, in silence.
        ...(pair && text.includes("buf") ? { own: true } : {}),
      });
    }
  };

  for (const form of forms) {
    const name = nameOf(form);
    if (NOT_HERE.test(name) || /^(j\w*|bal|b(gez|ltz)al|c[ft]c1)$/.test(name)) continue;
    if (/^([ls](w|h|b|hu|bu|l|c|d|wl|wr|wc1|dc1|\.s|\.d)|u[ls](w|h|hu))$/.test(name)) {
      memory(form, name);
      continue;
    }
    if (form.includes("%")) {
      const high = "lui $t2, %hi(buf)";
      add(form.replace("label", "buf"), "i", form.includes("$t2") ? { pre: high } : {});
      continue;
    }
    const kind = /\.d(\.|$)/.test(name)
      ? /^cvt\.d/.test(name)
        ? "i"
        : "d"
      : /^(add|addi|sub|subi|neg|abs)$/.test(name)
        ? "n"
        : name === "mulo"
          ? "o"
          : name === "mulou"
            ? "p"
            : /^(div|rem)u?$/.test(name)
              ? "z"
              : "i";
    if (form.endsWith("label") && !name.startsWith("la")) {
      const values = form.includes(",-100,") ? signed : form.includes(",100000,") ? large : [null];
      for (const value of values)
        add(
          (value === null ? form : form.replace(/,-?\d+,/, `,${value},`))
            .replace(/label$/, "LAB")
            .replace("$t1", "$t6"),
          kind,
          { pre: "move $t6, $t1\nli $t1, 7", post: "li $t1, 9\nLAB:" },
        );
      continue;
    }
    const last = /,(-?\d+)$/.exec(form)?.[1];
    if (last && !form.includes("$f") && !name.startsWith("mov") && name !== "la") {
      const values = /^(sll|srl|sra|rotr|rol|ror)$/.test(name)
        ? [0, 1, 15, 16, 31]
        : last === "100000"
          ? large
          : last === "-100"
            ? signed
            : unsigned;
      for (const value of values) {
        if (kind === "n" && Math.abs(Number(value)) > 1e6) continue;
        if (kind === "z" && value === 0) continue;
        if (kind === "o" && !(Math.abs(Number(value)) <= 65535)) continue;
        if (kind === "p" && !(Number(value) >= 0 && Number(value) <= 65536)) continue;
        const text = form.replace(/-?\d+$/, String(value));
        const own =
          // To LLVM `addi $t1, $t2, 65535` adds -1: MARS adds what it says.
          (/^(add|sub|slt|s[eglnt])/.test(name) && Number(value) > 32767) ||
          // LLVM divides by these without a division, so hi and lo stay.
          (kind === "z" && [1, -1, "0xffffffff"].includes(value));
        if (!items.some((item) => item.text === text)) add(text, kind, own ? { own } : {});
      }
      continue;
    }
    if (form.includes("label")) {
      for (const at of [0, 4])
        add(form.replace("label+100000", `buf+${40000 + at}`).replace("label", "buf"), "i", {
          pre: `li $t2, ${12 + at}`,
        });
      continue;
    }
    if (/100000?(\(|$)/.test(form) && name === "la") {
      for (const value of [100, -100, 40000, 100000])
        add(form.replace(/-?\d+(?=\(|$)/, String(value)), "i");
      continue;
    }
    add(form, kind);
  }

  // The address after a jump and its slot is that of a label.
  const link = (from: string) => `LABb:\nli $t1, 3\nLAB: subu $t1, ${from}, $t4\nsltiu $t1, $t1, 9`;
  add("j LAB", "i", { pre: "li $t1, 7", post: "li $t1, 9\nLAB:" });
  for (const text of ["jal LAB", "bal LAB"])
    add(text, "i", { pre: "la $t4, LABb", post: link("$ra") });
  add("jr $t4", "i", { pre: "la $t4, LAB\nli $t1, 7", post: "li $t1, 9\nLAB:" });
  add("jalr $t6", "i", { pre: "la $t6, LAB\nla $t4, LABb", post: link("$ra") });
  add("jalr $t7,$t6", "i", { pre: "la $t6, LAB\nla $t4, LABb", post: link("$t7") });
  for (const name of ["bgezal", "bltzal"])
    add(`${name} $t2,LAB`, "i", { pre: "li $t1, 7", post: "li $t1, 9\nLAB:" });
  // The condition flags alone: MARS refuses the rest.
  add("ctc1 $t1,$f31", "i", {
    pre: "lui $t6, 0xfe80\nand $t1, $t1, $t6",
    post: "cfc1 $t1,$f31\nand $t1, $t1, $t6",
  });
  add("ctc1 $t6,$f25", "i", { pre: "andi $t6, $t1, 0xff", post: "cfc1 $t1,$f25" });
  return complete(items, forms);
}

/** What LLVM calls otherwise. */
const inLlvm = (text: string) =>
  text
    .replace(/^(mov[tf]\S* [^,\n]+,[^,\n$]*\$\w+)$/gm, "$1,$$fcc0")
    .replace(/^(mov[tf]\S* \S+),1$/gm, "$1,$$fcc1")
    .replace(/^(c\.\S+) 1,/gm, "$1 $$fcc1,")
    .replace(/^(bc1[tf]) 1,/gm, "$1 $$fcc1,")
    // The next instruction would be in the delay slot of these: LLVM puts nothing there.
    .replace(/^(b(?:ge|gt|le|lt)u? \S+)$/gm, "$1\nnop")
    .replace(/^(divu?) (\$\w+,\$\w+)$/gm, "$1 $$zero,$2")
    .replace(/(c[ft]c1 \$\w+, ?)\$f/g, "$1$$")
    .replace(/^mfc1\.d (\$t\d),\$f2$/gm, "mfc1 $1,$$f2\nmfc1 $$t2,$$f3")
    .replace(/^mtc1\.d (\$t\d),\$f2$/gm, "mtc1 $1,$$f2\nmtc1 $$t2,$$f3");

export const MIPS: Machine = {
  title: "MIPS",
  cases: MIPS_CASES,
  row: 4 * MIPS_ROW,
  inputs: mipsInputs(),
  assembler: ["-triple=mipsel-linux-gnu", "-mcpu=mips32r2"],
  // Its floating point is that of MARS's time: `$f1` is the high half of `$f0`.
  emulator: ["qemu-mipsel", "-cpu", "24Kf"],
  delays: true,
  items: mipsItems,
  name: ({ text, pre }) => `mips ${text}${pre ? ` after ${pre.split("\n").pop()}` : ""}`,
  first: firstOf(4 * MIPS_ROW),
  program: (items, by, delayed) =>
    build(MIPS, items, by, {
      head: by === "here" ? (delayed ? ".set noreorder\n" : "") : ".set reorder\n",
      before: ({ kind }, label) =>
        [
          `la $s0, in_${kind}`,
          "la $s1, out",
          `li $s2, ${MIPS_CASES}`,
          `${label}:`,
          ...[1, 2, 3].map((n) => `lw $t${n}, ${4 * (n - 1)}($s0)`),
          "lw $t0, 12($s0)",
          "mthi $t0",
          "lw $t0, 16($s0)",
          "mtlo $t0",
          "lw $t0, 20($s0)",
          by === "here" ? "ctc1 $t0,$f31" : "ctc1 $t0,$31",
          ...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => `lwc1 $f${n}, ${32 + 4 * n}($s0)`),
        ].join("\n"),
      after: (label) =>
        [
          "sw $t1, 0($s1)",
          "mfhi $t0",
          "sw $t0, 4($s1)",
          "mflo $t0",
          "sw $t0, 8($s1)",
          "cfc1 $t0,$f31",
          "lui $t4, 0xfe80",
          "and $t0, $t0, $t4",
          "sw $t0, 12($s1)",
          ...[0, 1, 2, 3].map((n) => `swc1 $f${n}, ${16 + 4 * n}($s1)`),
          `addiu $s0, $s0, ${4 * MIPS_CASE}`,
          `addiu $s1, $s1, ${4 * MIPS_ROW}`,
          "addiu $s2, $s2, -1",
          `bnez $s2, ${label}`,
          "lw $v0, calls",
          "li $a0, 1",
          "la $a1, out",
          `li $a2, ${MIPS_CASES * 4 * MIPS_ROW}`,
          "syscall",
        ].join("\n"),
      end: "lw $v0, calls+4\nli $a0, 0\nsyscall",
      change: (text) => {
        if (by === "there") return inLlvm(text);
        // Nothing in the slots.
        return delayed ? text.replace(/^((?:\w+: *)?(?:b(?!reak)|j)\w* .*)$/gm, "$1\nnop") : text;
      },
    }),
  level({ text }, out) {
    const words = new Uint32Array(out.buffer, out.byteOffset, out.length / 4);
    // Whether it makes a double.
    const wide = /^(cvt\.d\.\w|(?!cvt)\S+(\.d|dc1)) /.test(text);
    for (let at = 0; at < words.length; at += MIPS_ROW) {
      // `mul` may leave anything in hi and lo.
      if (text.startsWith("mul ")) words.fill(0, at + 1, at + 3);
      // Which NaN comes of an operation is the processor's.
      for (let n = at + 4; n < at + MIPS_ROW; n++) {
        const [low = 0, high = 0] = [words[n], words[n + 1]];
        if (wide && n % 2 === 0) {
          const top = high & 0x7fffffff;
          if (top > 0x7ff00000 || (top === 0x7ff00000 && low !== 0)) {
            words[n] = 0;
            words[n + 1] = 0x7ff80000;
          }
        } else if (!wide && (low & 0x7fffffff) > 0x7f800000) words[n] = 0x7fc00000;
      }
    }
  },
};

// ---- Data

/** Lines, and where LLVM has another meaning for one, what says the same to it. */
export type Line = string | [line: string, llvm: string];

const VALUES: Line[] = [
  ".byte 1,2,3",
  ".byte 255",
  ".byte -128",
  ".byte -129",
  ".byte 256",
  ".byte 0xff",
  ".byte 'a', 'b'",
  // LLVM knows no `'\\0'`.
  [".byte '\\n', '\\t', '\\0', '\\\\', '\\'', ' '", ".byte '\\n', '\\t', 0, '\\\\', '\\'', ' '"],
  ".byte ';'",
  ".byte '#'",
  ".byte ','",
  ".byte ':'",
  ".byte '\"'",
  ".half 1,-1",
  ".half 65535",
  ".half 0xffff",
  ".half -32768",
  ".half -32769",
  ".half 65536",
  // The simulators align a value to its size.
  [".byte 1\n.half 2", ".byte 1\n.balign 2\n.half 2"],
  [".byte 1\n.word 2", ".byte 1\n.balign 4\n.word 2"],
  ".byte 1\n.align 2\n.word 2",
  ".byte 1\n.align 3\n.word 2",
  [".half 1\n.word 2", ".half 1\n.balign 4\n.word 2"],
  ".word 1,2,3",
  ".word -1",
  ".word 4294967295",
  ".word -2147483648",
  ".word 0xffffffff",
  ".word 0x80000000",
  ".word -0x80000000",
  ".word 4294967296",
  ".word -2147483649",
  ".word -4294967295",
  ".word 0x123456789",
  ".word 010",
  ".word 0777",
  ".word 0b101",
  ".word 0X1f",
  ".word +5",
  ".word 'a'",
  ".word 5 # c",
  ".word 1.5",
  [".word 1,,2", ".word 1, 2"],
  ".word (1)",
  ".word 1<<4",
  ".word a",
  "x: .word 7\n.word x, -1, 1",
  "x: .word 7\n.word x+4",
  "x: .word 7\n.word x-4",
  "x: .word x",
  "x: .word y\ny: .word x",
  "x: .word 7\ny: .word y-x",
  "e: .word 7\n.word e+4",
  "table: .word 7\n.word table+4",
  "add: .word 1\n.word add",
  "x: .word 1\nx: .word 2",
  ".float 1.5",
  ".float -0.0",
  ".float 1e10",
  ".float 3",
  ".float 0.1",
  ".float 1e-45",
  ".float 1e39",
  ".float 3.4028235e38",
  ".float 1.17549435e-38",
  ".float 16777217",
  ".float 1.00000017881393432617187499",
  ".float 1.00000017881393432617187500",
  ".float 1.00000017881393432617187501",
  ".double 1.5",
  ".double 0.1",
  ".double 1e308",
  ".double 1e309",
  ".double 4.9e-324",
  ".double 2.2250738585072011e-308",
  ".double 9007199254740993",
  ".double 1.7976931348623157e308",
  [".double 123456789012345678901234567890", ".double 123456789012345678901234567890.0"],
  [".byte 1\n.double 2", ".byte 1\n.balign 8\n.double 2"],
  '.ascii "ab"',
  '.ascii "ab","cd"',
  '.asciz "ab"',
  '.asciz "ab","cd"',
  '.string "a\\nb\\tc\\\\d\\"e"',
  '.string "a\\rb\\bc\\fd"',
  '.string "a\\0b"',
  '.string "a\\101b"',
  '.string "a\\qb"',
  '.string "é€😀"',
  '.string "a#b"',
  '.string "a;b"',
  '.string "a//b"',
  '.string ""',
  '.string "a',
  ".space 4",
  ".space 0",
  [".space 3\n.word 1", ".space 3\n.balign 4\n.word 1"],
  ".space -1",
  ".zero 4",
  ".byte 1\n.balign 8\n.byte 2",
  ".byte 1\n.p2align 2\n.byte 2",
  ".byte 1\n.align 4\n.byte 1",
  ".2byte 1",
  ".4byte 1",
  [".section .rodata\n.word 5", ".word 5"],
  ".word 1; .word 2",
  ".word 1 /* c */",
];

export const DATA: Record<Dialect["id"], Line[]> = {
  riscv: [
    ...VALUES,
    ".dword 1",
    ".dword -1",
    ".dword 0xffffffff",
    ".dword 0x7fffffffffffffff",
    ".dword 0x8000000000000000",
    ".dword 0xffffffffffffffff",
    ".dword 0x1ffffffffffffffff",
    ".dword 9223372036854775808",
    ".dword -5000000000",
    [".byte 1\n.dword 2", ".byte 1\n.balign 4\n.dword 2"],
    ".8byte 1",
  ],
  mips: [...VALUES, '.asciiz "ab"', '.asciiz "ab", "cd"'].map((entry): Line => {
    // LLVM has no `.half` for MIPS.
    const [line, llvm] = typeof entry === "string" ? [entry, entry] : (entry as [string, string]);
    return [line, llvm.replaceAll(".half", ".2byte")];
  }),
};
