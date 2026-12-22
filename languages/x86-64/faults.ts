/**
 * What to say of a program that did not end by itself: why the processor, Linux
 * or this machine (machine.ts) stopped it, and at which instruction.
 */
import { callName } from "./calls.ts";
import type { End, Machine } from "./machine.ts";
import type { Program, Section, Syntax } from "./program.ts";

/** The end of a program that is an error; `at` is the address of its instruction. */
export interface Fault {
  at: number;
  message: string;
}

/** Where the stack of Blink's Linux ends, and how large it is. */
const STACK_TOP = 0x500000000000;
const STACK_SIZE = 8 << 20;

/** Blink's reasons (its machine.h), those a program can meet. */
const TRAP = {
  halt: -1,
  undecoded: -2,
  undefined: -3,
  segment: -4,
  division: -6,
  float: -7,
  privileged: -8,
  simd: -9,
  int80: -128,
  step: 1,
  breakpoint: 3,
};

const hex = (value: number | bigint) => `0x${value.toString(16)}`;

const exit = (syntax: Syntax) =>
  syntax === "nasm"
    ? "`mov eax, 60`, `xor edi, edi`, `syscall`"
    : "`mov $60, %eax`, `xor %edi, %edi`, `syscall`";

const inside = (address: number) => (s: Section) =>
  address >= s.start && address < s.start + s.size;

/** The label at `address` or the last before it in its section. */
export function labelAt({ labels, sections }: Program, address: number): string | undefined {
  const section = sections.find(inside(address));
  if (!section) return undefined;
  const label = labels.findLast(([, at]) => at <= address);
  if (!label || label[1] < section.start) return undefined;
  const more = address - label[1];
  return more === 0 ? label[0] : `${label[0]}+${more}`;
}

/** An access to memory that failed, or a jump to where no code is. */
function segment(
  { at, from, fault: address, access }: Extract<End, { by: "fault" }>,
  program: Program,
  machine: Machine,
  syntax: Syntax,
): Fault {
  const fault = Number(address);
  const target = program.sections.find(inside(fault));
  if (!program.sections.some((s) => s.code && inside(at)(s))) {
    // In full, where the address of an instruction is a rounded number.
    const to = hex(fault === at ? address : at);
    const where = target
      ? `${to}, in \`${target.name}\`, which is not for code`
      : `${to}, ${machine.read(at, 1).length === 1 ? "memory that is not for code" : "where no code is"}`;
    // `ret`, with a prefix or with a number of bytes.
    const [first = 0, second = 0] = machine.read(from, 2);
    if (![0xc2, 0xc3].includes(first === 0xf2 || first === 0xf3 ? second : first))
      return { at: from, message: `This goes to address ${where}` };
    if (machine.registers().general[4] === machine.top + 8n)
      return {
        at: from,
        message: `\`ret\` has no way back, as the stack holds no call here: a program ends with the system call \`exit\` (${exit(syntax)})`,
      };
    return {
      at: from,
      message: `\`ret\` goes to the address on top of the stack, which is ${where}: does this function pop all that it pushed?`,
    };
  }
  if (access === "unaligned")
    return {
      at,
      message: `This wants an address that is a multiple of ${address % 16n === 0n ? "32" : "16"}, and gets ${hex(address)}: put \`${syntax === "nasm" ? "align 32" : ".balign 32"}\` before the data, or take the instruction for any address (\`movups\`, \`movdqu\`)`,
    };
  const verb = access === "write" ? "writes to" : "reads";
  if (fault < STACK_TOP - STACK_SIZE && fault > STACK_TOP - 9 * STACK_SIZE)
    return {
      at,
      message: `This ${verb} address ${hex(address)}, below the ${STACK_SIZE >> 20} MiB of the stack. Is the stack full, by a function that calls itself without an end?`,
    };
  if (access === "write" && machine.read(fault, 1).length === 1)
    return {
      at,
      message: `This writes to ${hex(address)}, ${target ? `in \`${target.name}\`, which` : "memory that"} can only be read`,
    };
  const small = fault >= 0 && fault < 65536 ? ". Should a register hold an address here?" : "";
  return {
    at,
    message: `This ${verb} address ${hex(address)}, where the program has no memory${small}`,
  };
}

function trap(
  end: Extract<End, { by: "fault" }>,
  program: Program,
  machine: Machine,
  syntax: Syntax,
): Fault {
  const { at } = end;
  const nasm = syntax === "nasm";
  const say = (message: string) => ({ at, message });
  switch (end.trap) {
    case TRAP.segment:
      return segment(end, program, machine, syntax);
    case TRAP.division:
      return say(
        `This division has no result: the divisor is 0, or the quotient is too large for its register. Has \`rdx\` the upper half of the number? (${nasm ? "`xor edx, edx`, or `cqo` if it has a sign" : "`xor %edx, %edx`, or `cqto` if it has a sign"})`,
      );
    case TRAP.undecoded:
    case TRAP.undefined: {
      if (!program.code.has(at))
        return say(
          `At ${hex(at)} is no instruction of the program: it runs into data, or into the middle of an instruction`,
        );
      const [first, second] = machine.read(at, 2);
      if (first === 0x0f && second === 0x0b)
        return say("`ud2` stops a program, at a place it must not reach");
      if (first === 0xf0)
        return say("`lock` goes only with an instruction that reads and writes memory");
      return say(
        "The processor here does not have this instruction. It has those of a processor with AVX2, BMI2 and FMA, without AES, SHA, AVX-512, MMX, `fxsave` and `xsave`",
      );
    }
    case TRAP.halt:
    case TRAP.privileged:
      return say(
        `This instruction is for the operating system. A program ends with the system call \`exit\`: ${exit(syntax)}`,
      );
    case TRAP.int80:
      return say(
        `\`int ${nasm ? "" : "$"}0x80\` is the call of 32-bit programs, and does not work here: write \`syscall\`, with 1 for \`write\` or 60 for \`exit\` in \`rax\`, and what it takes in \`rdi\`, \`rsi\`, \`rdx\``,
      );
    case TRAP.float:
    case TRAP.simd:
      return say("Floating point stopped here, as the program asked for with its control word");
    default:
      return say("Linux does not have this interrupt: a program calls it with `syscall`");
  }
}

/** Whether a program stopped where its text says so, by `int3` or a like one. */
export const isBreakpoint = (end: End) =>
  end.by === "fault" && (end.trap === TRAP.breakpoint || end.trap === TRAP.step);

/** Why a program ended, if that is an error. */
export function faultOf(
  end: End,
  program: Program,
  machine: Machine,
  syntax: Syntax,
): Fault | undefined {
  switch (end.by) {
    case "exit":
      return undefined;
    case "fault":
      return isBreakpoint(end) ? undefined : trap(end, program, machine, syntax);
    case "end":
      // A piece of code without a start ends where its text does.
      return program.whole
        ? {
            at: end.at,
            message: `The program runs on after its last instruction: end it with the system call \`exit\` (${exit(syntax)})`,
          }
        : undefined;
    case "call": {
      const name = callName(end.call);
      if (name === "mmap")
        return {
          at: end.at,
          message:
            "This asks for memory shared with a file (`MAP_SHARED`), and what is written there would not reach the file here: write with the system call `write`, or take `MAP_PRIVATE`",
        };
      return {
        at: end.at,
        message: name
          ? `Linux's system call \`${name}\` (${end.call}) is not here: the program is alone, with files in memory, and without a network`
          : `Linux has no system call ${end.call}, the number in \`rax\``,
      };
    }
    case "control":
      return {
        at: end.at,
        message:
          "This changes how `xmm` and `ymm` registers round, take tiny numbers for 0, or stop at exceptions. Only the usual way (0x1f80) works here",
      };
    case "mmx":
      return {
        at: end.at,
        message:
          "The registers `mm0` to `mm7` do not work here: use `xmm0` to `xmm15`, for which nearly all these instructions are too",
      };
    case "crash":
      return {
        at: end.at,
        message:
          "The machine gives up here: its memory of 512 MiB is full, or it has a fault of its own",
      };
  }
}
