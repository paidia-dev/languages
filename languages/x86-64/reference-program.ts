/**
 * A program that runs every kind of instruction on edge values and prints the
 * registers, the flags and the memory after each: a processor's answers and
 * Blink's can then be compared (reference.ts). It is made from NASM's own table
 * of instructions (x86/insns.dat) and from the list below of those that the
 * table writes in short.
 */

/** One instruction as it is written, and which flags the processor leaves undefined after it. */
export interface Case {
  text: string;
  /** The instruction, where the text has others too. */
  name?: string;
  undefined: number;
  unit: "int" | "vec" | "mmx" | "fpu";
}

const F = { CF: 1, PF: 4, AF: 0x10, ZF: 0x40, SF: 0x80, OF: 0x800 };
const ALL = F.CF | F.PF | F.AF | F.ZF | F.SF | F.OF;

/** The registers of the operands, in their order, by size. */
const REGISTERS: Record<number, string[]> = {
  8: ["bl", "sil", "dil", "r8b"],
  16: ["bx", "si", "di", "r8w"],
  32: ["ebx", "esi", "edi", "r8d"],
  64: ["rbx", "rsi", "rdi", "r8"],
};
const ACCUMULATOR: Record<number, string> = { 8: "al", 16: "ax", 32: "eax", 64: "rax" };
const SIZE: Record<number, string> = {
  8: "byte",
  16: "word",
  32: "dword",
  64: "qword",
  80: "tword",
  128: "oword",
  256: "yword",
};
/** The first place in memory, with bytes to read before and after it. */
const at = (size: number, offset = 32) => `${SIZE[size] ?? ""} [buf+${offset}]`.trim();

/** Those of the general registers. `r`: a register; `m`: a register or memory; `a`: rax; `i`: a number. */
const INTEGER: [names: string, sizes: number[], operands: string, flags: number][] = [
  ["mov", [8, 16, 32, 64], "m,r r,m m,i", 0],
  ["add adc sub sbb cmp", [8, 16, 32, 64], "m,r r,m m,i a,i", 0],
  ["and or xor", [8, 16, 32, 64], "m,r r,m m,i a,i", F.AF],
  ["test", [8, 16, 32, 64], "m,r m,i a,i", F.AF],
  ["inc dec neg not", [8, 16, 32, 64], "m", 0],
  ["mul imul", [8, 16, 32, 64], "m", F.SF | F.ZF | F.AF | F.PF],
  ["imul", [16, 32, 64], "r,m r,m,i", F.SF | F.ZF | F.AF | F.PF],
  ["div idiv", [8, 16, 32, 64], "m", ALL],
  ["shl shr sar", [8, 16, 32, 64], "m,1", F.AF],
  ["rol ror rcl rcr", [8, 16, 32, 64], "m,1", 0],
  ["shl shr sar", [32, 64], "m,c m,s", F.AF | F.OF],
  ["shl shr sar", [8, 16], "m,c m,s", F.AF | F.OF | F.CF],
  ["rol ror rcl rcr", [8, 16, 32, 64], "m,c m,s", F.OF],
  ["shld shrd", [32, 64], "m,r,c m,r,s", F.AF | F.OF],
  ["bt bts btr btc", [16, 32, 64], "x,r m,s", F.OF | F.SF | F.AF | F.PF],
  ["bsf bsr", [16, 32, 64], "r,m", F.CF | F.OF | F.SF | F.AF | F.PF],
  ["popcnt", [16, 32, 64], "r,m", 0],
  ["lzcnt tzcnt", [16, 32, 64], "r,m", F.OF | F.SF | F.AF | F.PF],
  ["bswap", [32, 64], "r", 0],
  ["xchg", [8, 16, 32, 64], "m,r", 0],
  ["xadd cmpxchg", [8, 16, 32, 64], "m,r", 0],
  ["cmovo cmovno cmovb cmovae cmove cmovne cmovbe cmova", [16, 32, 64], "r,m", 0],
  ["cmovs cmovns cmovp cmovnp cmovl cmovge cmovle cmovg", [16, 32, 64], "r,m", 0],
  ["seto setno setb setae sete setne setbe seta", [8], "m", 0],
  ["sets setns setp setnp setl setge setle setg", [8], "m", 0],
  ["movbe", [16, 32, 64], "M,r r,M", 0],
  ["andn", [32, 64], "r,r,m", F.AF | F.PF],
  ["bextr bzhi", [32, 64], "r,m,r", F.AF | F.PF | F.SF],
  ["blsi blsr blsmsk", [32, 64], "r,m", F.AF | F.PF],
  ["pdep pext mulx", [32, 64], "r,r,m", 0],
  ["sarx shlx shrx", [32, 64], "r,m,r", 0],
  ["rorx", [32, 64], "r,m,s", 0],
  ["adcx adox", [32, 64], "r,m", 0],
];

/** Those that fit no pattern. */
const SINGLE: [text: string, flags?: number][] = [
  ...["cbw", "cwde", "cdqe", "cwd", "cdq", "cqo", "clc", "stc", "cmc", "lahf", "sahf"],
  ...["movzx ebx, sil", "movzx ebx, si", "movzx rbx, sil", "movzx rbx, si", "movzx bx, sil"],
  ...["movsx ebx, sil", "movsx ebx, si", "movsx rbx, sil", "movsx rbx, si", "movsx bx, sil"],
  ...["movsxd rbx, esi", "movsxd rbx, dword [buf+32]", "movsx rbx, word [buf+33]"],
  ...["lea rbx, [rsi+rdi*4+100]", "lea ebx, [rsi+rdi*8-1]", "lea bx, [rsi+rdi]"],
  ...["lea rbx, [esi+edi*2+7]", "add ah, bl", "mov bh, dh", "xchg ah, al", "sub ch, 200"],
  ...["movzx ebx, ah", "movsx ebx, ch", "xor eax, eax", "nop", "xchg rax, rbx", "xchg eax, eax"],
  ...[
    "cmpxchg8b [buf+32]",
    "cmpxchg16b [buf+32]",
    "lock add [buf+32], rbx",
    "lock dec byte [buf+35]",
  ],
  ...["crc32 ebx, sil", "crc32 ebx, si", "crc32 ebx, esi", "crc32 rbx, rsi", "crc32 rbx, sil"],
  ...["push rbx\npop rsi", "push 0x12345678\npop rsi", "push -5\npop rsi", "push bx\npop si"],
  ...[
    "push qword [buf+32]\npop qword [buf+40]",
    "pushfq\npop rbx",
    "push rsp\npop rbx\nsub rbx, rsp",
    // The address is that after the stack pointer moved.
    "push rbx\npush rsi\npop qword [rsp]\npop rdi",
    "push rbx\npush rbx\npush rsi\npop qword [rsp+8]\npop rdi\npop rsi",
  ],
  ...[
    "and ebx, 0xcd5\npush rbx\npopfq\npushfq\npop rsi",
    "enter 32, 0\nleave",
    // Each frame's address less the stack pointer, and what `enter` took from the frames before.
    ...["", "pop rsi\n", "pop rsi\npop rdi\n"].map(
      (outer, i) =>
        `lea rbp, [buf+64]\nenter 16, ${i + 1}\nadd rsp, 16\npop rbx\nsub rbx, rsp\n${outer}pop r8\nsub rbp, rsp`,
    ),
    "std\npushfq\npop rbx\ncld",
    "mov ecx, ecx",
  ],
  ...[
    "jrcxz $+4\ninc rbx",
    "jecxz $+5\ninc rbx",
    "mov cx, 3\nl%$: inc rbx\nloop l%$".replace("mov cx", "mov ecx"),
  ],
  "movnti [buf+32], rbx",
  ...[
    "mov [qword buf], al",
    "mov [qword buf], rax",
    "mov al, [qword buf+7]",
    "mov rax, [qword buf+7]",
  ],
  "mov ebx, buf\nand eax, 31\nxlatb",
  ...["bt", "bts", "btr", "btc"].map((name) => `and esi, 255\n${name} [buf+32], rsi`),
  ...["loope", "loopne"].map((name) => `mov ecx, 3\nl%$: inc rbx\n${name} l%$`),
  ...["o", "no", "b", "ae", "e", "ne", "be", "a", "s", "ns", "p", "np", "l", "ge", "le", "g"].map(
    (condition) => `j${condition} l%$\nnot rbx\nl%$:`,
  ),
].map((text): [string] => [text]);

/** The string instructions, with their registers set first. */
const STRINGS = ["b", "w", "d", "q"].flatMap((size) => [
  ...["movs", "stos", "lods"].flatMap((name) => [`${name}${size}`, `rep ${name}${size}`]),
  ...["cmps", "scas"].flatMap((name) => [
    `${name}${size}`,
    `repe ${name}${size}`,
    `repne ${name}${size}`,
  ]),
]);

const NUMBERS: Record<number, string[]> = {
  8: ["0", "1", "0x7f", "0x80", "0xff"],
  16: ["1", "-1", "0x7fff", "0x8000", "0x1234"],
  32: ["1", "-1", "0x7fffffff", "0x80000000", "0x12345678"],
  64: ["1", "-1", "0x7fffffff", "-0x80000000", "0x12345678"],
};
const COUNTS = ["0", "1", "2", "7", "9", "31", "33", "63"];

function integers(): Case[] {
  const found: Case[] = [];
  const add = (text: string, undefined_: number, name?: string) =>
    found.push({ text, undefined: undefined_, unit: "int", ...(name ? { name } : {}) });
  for (const [names, sizes, patterns, flags] of INTEGER)
    for (const name of names.split(" "))
      for (const size of sizes)
        for (const pattern of patterns.split(" ")) {
          let register = 0;
          let texts = [""];
          const extend = (all: string[]) => {
            texts = texts.flatMap((text) => all.map((one) => (text ? `${text}, ${one}` : one)));
          };
          for (const kind of pattern.split(",")) {
            const own = REGISTERS[size]?.[register] ?? "";
            if (kind === "a") extend([ACCUMULATOR[size] ?? ""]);
            else if (kind === "i") extend(NUMBERS[size] ?? []);
            else if (kind === "s") extend(COUNTS);
            else if (kind === "c") extend(["cl"]);
            else if (kind === "1") extend(["1"]);
            else {
              register++;
              // A bit's number may reach outside of the memory: only a register then.
              extend(kind === "m" ? [own, at(size)] : kind === "M" ? [at(size)] : [own]);
            }
          }
          for (const operands of texts) add(`${name} ${operands}`, flags);
        }
  for (const [text, flags = 0] of SINGLE) add(text, flags);
  for (const text of STRINGS)
    add(
      `lea rsi, [buf+8]\nlea rdi, [buf+40]\npushfq\nand ecx, 3\npopfq\n${text}\npushfq\nsub rdi, buf\nsub rsi, buf\npopfq`,
      0,
      text,
    );
  // From the highest address to the lowest.
  for (const text of STRINGS)
    if (text.startsWith("rep"))
      add(
        `lea rsi, [buf+40]\nlea rdi, [buf+56]\nmov ecx, 5\nstd\n${text}\npushfq\nsub rdi, buf\nsub rsi, buf\npopfq\ncld`,
        0,
        `std ${text}`,
      );
  return found;
}

/** More of the vectors: memory at several addresses, what a mask chooses, the upper halves. */
const VECTORS = [
  ...["vpgatherdd", "vgatherdps", "vpgatherdq", "vgatherdpd"].flatMap((name) => {
    const index = /q$|pd$/.test(name) ? "xmm2" : "ymm2";
    return [
      `vpsrld ymm2, ymm2, 29\n${name} ymm1, [buf+${index}*4+8], ymm3`,
      `vpsrld ymm2, ymm2, 29\n${name} xmm1, [buf+xmm2*8], xmm3`,
    ];
  }),
  ...["vpgatherqq", "vgatherqpd"].flatMap((name) => [
    `vpsrlq ymm2, ymm2, 61\n${name} ymm1, [buf+ymm2*8], ymm3`,
    `vpsrlq ymm2, ymm2, 61\n${name} xmm1, [buf+xmm2*8], xmm3`,
  ]),
  ...["vpgatherqd", "vgatherqps"].flatMap((name) => [
    `vpsrlq ymm2, ymm2, 61\n${name} xmm1, [buf+ymm2*8], xmm3`,
    `vpsrlq ymm2, ymm2, 61\n${name} xmm1, [buf+xmm2*4], xmm3`,
  ]),
  ...["vzeroupper", "vzeroall", "mov edi, buf+32\nmaskmovdqu xmm1, xmm2"],
];
/** The old unit's ways to round, and its precisions. */
const CONTROLS = ["0x037f", "0x077f", "0x0b7f", "0x0f7f", "0x027f", "0x007f"]
  .flatMap((control) =>
    ["frndint", "fistp dword [buf+32]", "fistp qword [buf+32]", "fadd st0, st1", "fdiv st0, st1"]
      .concat("fsqrt", "fst qword [buf+32]", "fst dword [buf+32]")
      .map((text) => `push ${control}\nfldcw [rsp]\nadd rsp, 8\n${text}`),
  )
  .concat(
    "fld1\nfld1\nfld1\nfld1",
    "fstp st0\nfstp st0\nfstp st0\nfstp st0\nfstp st0\nfstp st0",
    "fadd st0, st6",
  );

/** What Blink has of what the table marks with these. */
const UNITS =
  /^(FPU|MMX|SSE|SSE2|SSE3|SSSE3|SSE41|SSE42|AVX|AVX2|FMA|F16C|PCLMUL|AVXPCLMUL|KATMAI|WILLAMETTE|PRESCOTT|HASWELL|BROADWELL|PENTIUM_MMX|P6|SANDYBRIDGE|NEHALEM)$/;
const NOT =
  /AVX512|AVX10|APX|PRIV|PROT|VMX|SVM|NOLONG|UNDOC|OBSOLETE|NEVER|3DNOW|CYRIX|AMX|MPX|FUTURE|SSE5|SSE4A|FMA4|XOP|TBM|RTM|AMD|VAES|VPCLMUL|AES|SHA|SM3|SM4|GFNI|AVXVNNI|AVXIFMA|AVXNECONVERT|PSEUDO|\bND\b/;
/** Those that save a state, stop, or reach for the processor's own. */
const LEFT_OUT =
  /^(F?N?SAVE|FRSTOR|F?N?STENV|FLDENV|FXSAVE64|FXRSTOR64|FXSAVE|FXRSTOR|LDMXCSR|STMXCSR|VLDMXCSR|VSTMXCSR|PREFETCH\w*|[LMS]FENCE|CLFLUSH\w*|MASKMOV\w*|VMASKMOVDQU|FWAIT|F?N?INIT|F?N?CLEX|FN?ENI|FN?DISI|FNOP|EMMS|SYSENTER|SYSEXIT|MONITOR|MWAIT|PAUSE)$/;

const IMMEDIATES = ["0", "1", "2", "5", "8", "13", "0x1b", "0x27", "0x5a", "0x81", "0xe4", "0xff"];

/** The operands the table's `kind` stands for; `n` is the operand's number. */
function operands(kind: string, n: number, name: string): string[] | undefined {
  const size = Number(/\d+$/.exec(kind)?.[0]);
  const vector = (letter: string) => `${letter}mm${n + 1}`;
  if (/^[xy]mmreg/.test(kind)) return [vector(kind[0] ?? "")];
  const rm = /^([xy])mmrm(\d*)$/.exec(kind);
  if (rm) return [vector(rm[1] ?? ""), rm[2] ? at(Number(rm[2]), 0) : "[buf]"];
  if (kind === "xmm0") return ["xmm0"];
  if (kind === "mmxreg") return [`mm${n + 1}`];
  if (/^mmxrm/.test(kind)) return [`mm${n + 1}`, at(64)];
  if (/^reg(32|64)(na)?$/.test(kind))
    return [REGISTERS[kind.startsWith("reg32") ? 32 : 64]?.[n] ?? ""];
  if (/^rm(8|16|32|64)$/.test(kind)) return [REGISTERS[size]?.[n] ?? "", at(size)];
  if (kind === "mem")
    return [
      /^(V?(MOV|LDD|BROADCAST|EXTRACT|INSERT|MASK|SHUF|UNPCK|P|MPS))/.test(name)
        ? "[buf]"
        : "[buf]",
    ];
  if (/^mem\d+$/.test(kind)) return [at(size, 0)];
  if (kind === "imm" || kind === "imm8" || kind === "sbyte") return IMMEDIATES;
  if (kind === "fpureg") return ["st1", "st3"];
  if (kind === "fpureg|to") return ["to st1"];
  if (kind === "fpu0") return ["st0"];
  if (kind === "reg_ax") return ["ax"];
  if (kind === "void") return [""];
  return undefined;
}

/** The forms of the table, that of floating point and vectors. */
export function table(text: string): Case[] {
  const found: Case[] = [
    ...VECTORS.map((one): Case => ({ text: one, undefined: 0, unit: "vec" })),
    ...CONTROLS.map((one): Case => ({ text: one, undefined: ALL, unit: "fpu" })),
  ];
  for (const line of text.split("\n")) {
    const [, name = "", kinds = "", code = "", flags = ""] =
      /^\s*(\w+)\s+(\S+)\s+\[(.*?)\]\s+(\S+)/.exec(line) ?? [];
    if (!name || NOT.test(flags) || /evex/.test(code) || LEFT_OUT.test(name)) continue;
    const marks = flags.split(",");
    if (!marks.some((mark) => UNITS.test(mark))) continue;
    // `*`: the operand may be left out; the form with it is the same.
    const lists = kinds
      .replaceAll("*", "")
      .split(",")
      .map((kind, n) => operands(kind, n, name));
    if (lists.some((list) => list === undefined)) continue;
    const unit = marks.includes("FPU") ? "fpu" : /mmx/.test(kinds) ? "mmx" : "vec";
    if (unit === "vec" && !/[xy]mm/.test(kinds)) continue;
    let texts = [""];
    lists.forEach((list = [], n) => {
      texts = texts.flatMap((before) => list.map((one) => (n === 0 ? one : `${before}, ${one}`)));
    });
    for (const one of texts)
      found.push({ text: `${name.toLowerCase()} ${one}`.trim(), undefined: 0, unit });
  }
  return found;
}

/** Numbers that look like chance and are the same each time. */
function chance(seed: number) {
  let state = BigInt(seed) * 0x9e3779b97f4a7c15n;
  return () => {
    state = BigInt.asUintN(64, state + 0x9e3779b97f4a7c15n);
    let z = state;
    z = BigInt.asUintN(64, (z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n);
    z = BigInt.asUintN(64, (z ^ (z >> 27n)) * 0x94d049bb133111ebn);
    return z ^ (z >> 31n);
  };
}

const EDGES = [
  ...[0n, 1n, 2n, 0x7fn, 0x80n, 0xffn, 0x7fffn, 0x8000n, 0xffffn, 0x7fffffffn, 0x80000000n],
  ...[0xffffffffn, 0x100000000n, 0x7fffffffffffffffn, 0x8000000000000000n, 0xffffffffffffffffn],
  ...[0x0123456789abcdefn, 0xfedcba9876543210n, 0xffffffff80000000n, 0x8080808080808080n],
];
const DOUBLES = [
  ...[0, -0, 1, -1, 1.5, -2.5, 0.1, 1e10, -3.7, 2 ** 31, -(2 ** 31), 2 ** 63, 1e308, 5e-324],
  ...[
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    2 ** 52 + 0.5,
    0.49999999999999994,
    1e-310,
  ],
].map((value) => new BigUint64Array(new Float64Array([value]).buffer)[0] ?? 0n);
// Quiet and signalling values that are no numbers, with something in them.
DOUBLES.push(0x7ff8000000000123n, 0xfff8000000000000n, 0x7ff0000000000001n);
const FLOATS = [
  ...[0, -0, 1, -1, 1.5, -2.5, 0.1, 1e10, -3.7, 2 ** 31, 65504, 65520, 1e38, 1e-45, 6e-8, 16777217],
  ...[Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0.49999997],
].map((value) => BigInt(new Uint32Array(new Float32Array([value]).buffer)[0] ?? 0));
FLOATS.push(0x7fc00123n, 0xffc00000n, 0x7f800001n);

/** What a unit's cases start from, `count` times: as lines of data. */
function vectors(count: number, unit: Case["unit"]): string[] {
  const lines: string[] = [];
  const quads = (values: bigint[]) =>
    lines.push(`dq ${values.map((value) => `0x${value.toString(16)}`).join(",")}`);
  for (let v = 0; v < count; v++) {
    const next = chance(v + 1);
    const pick = (list: bigint[]) => list[Number(next() % BigInt(list.length))] ?? 0n;
    const integer = () => (next() % 4n === 0n ? next() : pick(EDGES));
    const general = Array.from({ length: 15 }, integer);
    // rdx, so that some divisions have a result.
    if (v % 3 === 1) general[2] = 0n;
    if (v % 3 === 2) general[2] = BigInt.asUintN(64, BigInt.asIntN(64, general[0] ?? 0n) >> 63n);
    quads(general);
    quads([0x202n | (next() & BigInt(ALL))]);
    const kind = v % 3;
    const lane = () =>
      kind === 0 ? integer() : kind === 1 ? pick(DOUBLES) : pick(FLOATS) | (pick(FLOATS) << 32n);
    quads(Array.from({ length: 8 * 4 }, lane));
    quads(Array.from({ length: 10 }, unit === "int" ? integer : lane));
    // Eight numbers of 80 bits.
    for (let i = 0; i < 8; i++) {
      const values = [
        "0.0",
        "-0.0",
        "1.0",
        "-1.0",
        "0.1",
        "1.0e4000",
        "1.0e-4930",
        "__?Infinity?__",
        "-3.75",
        "12345678901234567890.0",
        "2.5",
        "0.5",
        "__?QNaN?__",
        "1.0e300",
        "-0.9",
        "3.0",
      ];
      lines.push(`dt ${values[Number(next() % BigInt(values.length))]}`, "dw 0,0,0");
    }
  }
  return lines;
}

/** The bytes of one state: a signal, 15 registers, the flags, 8 vectors, the memory, 8 of 16, two words. */
export const STATE = 8 + 120 + 8 + 256 + 80 + 128 + 16;
export const FLAGS_AT = 8 + 120;
export const VECTORS_AT = FLAGS_AT + 8;

const GENERAL = "rax rcx rdx rbx rbp rsi rdi r8 r9 r10 r11 r12 r13 r14 r15".split(" ");

/** The text of the program that runs `cases`, all of one unit, each from `count` states. */
export function program(cases: Case[], count: number, unit: Case["unit"]): string {
  const start = 120 + 8 + 256;
  const size = start + 80 + 128;
  const float = unit === "fpu";
  const lines = [
    "global _start",
    "section .bss",
    "alignb 64",
    `st: resb ${STATE}`,
    "resume: resq 1",
    "stack: resq 1",
    "cur: resq 1",
    "outp: resq 1",
    "out: resb 1<<16",
    `outend: resb ${STATE}`,
    // The end of the memory: nothing is behind it.
    "alignb 4096",
    "resb 4096",
    "edge:",
    "section .data",
    "align 64",
    // What follows it is for those that are written after its end.
    "buf: times 16 dq 0",
    "section .rodata",
    "align 64",
    "fixed: times 16 dq 1.5",
    "section .data",
    "align 16",
    "control: dd 0x1f80",
    "act: dq handler, 0x44000004, restorer, 0",
    "vectors:",
    ...vectors(count, unit),
    "section .text",
    "default abs",
    "handler:",
    "mov rsp, [stack]",
    "cld",
    "movzx edi, dil",
    "push rdi",
    "call save",
    "pop rdi",
    "call signal",
    "jmp [resume]",
    "restorer: ud2",
    "load:",
    "mov r15, [cur]",
    "cld",
    `lea rsi, [r15+${start}]`,
    "mov edi, buf",
    "mov ecx, 10",
    "rep movsq",
    ...Array.from({ length: 8 }, (_, i) => `vmovups ymm${i}, [r15+${128 + 32 * i}]`),
    "ldmxcsr [control]",
    ...(float
      ? ["fninit", ...[4, 3, 2, 1, 0].map((i) => `fld tword [r15+${start + 80 + 16 * i}]`)]
      : []),
    ...(unit === "mmx" ? [0, 1, 2, 3, 4].map((i) => `movq mm${i}, [r15+${128 + 40 * i}]`) : []),
    "push qword [r15+120]",
    "popfq",
    ...GENERAL.map((name, i) => `mov ${name}, [r15+${8 * i}]`),
    "ret",
    "save:",
    ...GENERAL.map((name, i) => `mov [st+${8 + 8 * i}], ${name}`),
    "pushfq",
    `pop qword [st+${FLAGS_AT}]`,
    "mov qword [st], 0",
    ...Array.from({ length: 8 }, (_, i) => `vmovups [st+${136 + 32 * i}], ymm${i}`),
    ...(unit === "mmx"
      ? [...Array.from({ length: 8 }, (_, i) => `movq [st+${472 + 16 * i}], mm${i}`), "emms"]
      : []),
    ...(float
      ? [
          `fnstsw [st+${472 + 128}]`,
          "sub rsp, 32",
          "fnstenv [rsp]",
          "mov ax, [rsp+8]",
          `mov [st+${472 + 136}], ax`,
          "add rsp, 32",
          ...Array.from({ length: 8 }, (_, i) => `fstp tword [st+${472 + 16 * i}]`),
          "fninit",
        ]
      : []),
    "cld",
    "mov esi, buf",
    "mov edi, st+392",
    "mov ecx, 10",
    "rep movsq",
    "ret",
    "emit:",
    "xor edi, edi",
    "signal:",
    "mov [st], rdi",
    "mov esi, st",
    "mov rdi, [outp]",
    `mov ecx, ${STATE / 8}`,
    "rep movsq",
    "mov [outp], rdi",
    "cmp rdi, outend",
    "jb flushed",
    "flush:",
    "mov rdx, [outp]",
    "mov esi, out",
    "sub rdx, rsi",
    "mov edi, 1",
    ".more: mov eax, 1",
    "syscall",
    "add rsi, rax",
    "sub rdx, rax",
    "jnz .more",
    "mov qword [outp], out",
    "flushed: ret",
    "_start:",
    "mov [stack], rsp",
    "mov qword [outp], out",
    ...[4, 5, 7, 8, 11].flatMap((signal) => [
      "mov eax, 13",
      `mov edi, ${signal}`,
      "mov esi, act",
      "xor edx, edx",
      "mov r10d, 8",
      "syscall",
    ]),
  ];
  cases.forEach(({ text }, i) => {
    lines.push(
      `mov qword [resume], n${i}`,
      "mov qword [cur], vectors",
      `c${i}: call load`,
      ...text.replaceAll("%$", String(i)).split("\n"),
      "call save",
      "call emit",
      `n${i}: add qword [cur], ${size}`,
      `cmp qword [cur], vectors+${size * count}`,
      `jb c${i}`,
    );
  });
  lines.push("call flush", "mov eax, 60", "xor edi, edi", "syscall");
  return lines.join("\n");
}

export const integerCases = integers;
