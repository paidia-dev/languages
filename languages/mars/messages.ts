/**
 * The simulators' messages for the reader: what they say, in one form, with what to write
 * instead where that can be said. Theirs were made for a window that shows the line beside them.
 */
import type { Dialect } from "./dialect.ts";
import type { Outcome } from "./execute.ts";

/** What to write for a directive of GNU's assembler, or a slip, that neither simulator has. */
const INSTEAD: Record<string, string> = {
  ".quad": "`.dword`, or two `.word`",
  ".long": "`.word`",
  ".int": "`.word`",
  ".short": "`.half`",
  ".hword": "`.half`",
  ".skip": "`.space`",
  ".equ": "`.eqv NAME, value`",
  ".set": "`.eqv NAME, value`",
  ".rodata": "`.section .rodata`",
  ".endm": "`.end_macro`",
  ".rept": "a loop, or `.word 0:8` for eight words of 0",
};

/** What a number of these can be, signed or not. */
const RANGES: Record<string, string> = {
  ".byte": "-128 to 255",
  ".half": "-32768 to 65535",
  ".word": "-2147483648 to 4294967295",
};

const PLAIN: [said: RegExp, plain: string][] = [
  [
    /^"(.+)" is not a recognized operator$/,
    "`$1` is no instruction, and no macro before this line",
  ],
  [
    /^forward reference or invalid parameters for macro "(.+)"$/,
    "`$1` is a macro with other parameters, or one that is defined further down",
  ],
  [/^Symbol "(.+)" not found in symbol table\.$/, "Nothing here is called `$1`"],
  [/^"(.+)" declared global label but not defined\.$/, "Nothing here is called `$1`"],
  [/^label "(.+)" already defined$/, "`$1` is already defined"],
  [/^"(.+)": operand is out of range$/, "`$1` does not fit here"],
  [
    /^"(.+)": Unsigned value is too large to fit into a sign-extended immediate$/,
    "`$1` does not fit here: the number is from -2048 to 2047",
  ],
  [
    /^"(.+)" cannot appear in the data segment\. Is a \.text directive missing\?$/,
    "`$1` cannot stand among the data: `.text` starts the instructions",
  ],
  [
    /^"(.+)" directive cannot appear in text segment$/,
    "`$1` cannot stand among the instructions: `.data` starts the data",
  ],
  [
    /^section name "(.+)" is unknown$/,
    "`$1` is no section here: `.data`, `.rodata`, `.bss` and `.text` are",
  ],
  [/^Error reading include file (.*)$/, "There is no other file to read here"],
  [/^String is not terminated\.$/, "This string has no closing quote"],
  [/^Macro started but not ended \(no \.end_macro directive\)$/, "This macro has no `.end_macro`"],
  [/^Detected a macro expansion loop \(recursive reference\)\. $/, "This macro uses itself"],
  [
    /^Branch target word address beyond 12-bit range$/,
    "This is too far away for a branch, which reaches 4096 bytes: branch around a `j`",
  ],
  [/^MARS currently ignores the \.set directive\.$/, "MARS does nothing with this `.set`"],
];

/** A register of MIPS without its `$`, as RISC-V writes them. */
const REGISTER = /^(?:zero|at|v[01]|a[0-3]|t\d|s[0-7]|k[01]|[gsf]p|ra|f(?:[12]?\d|3[01]))$/;

/** The instruction or directive of a line. */
const nameOf = (statement: string): string =>
  /^\s*(?:[\w.$]+\s*:\s*)?([\w.]+)/.exec(statement)?.[1] ?? "";

/** An assembler's message for the reader; `statement` is the text of its line. */
export function explain(said: string, statement: string, dialect: Dialect): string {
  // It repeats the line.
  const element = /\nInvalid language element: ([^\n]*)$/.exec(said)?.[1];
  const binary = /^0b([01]{1,64})$/.exec(element ?? /^"([^"]*)"/.exec(said)?.[1] ?? "")?.[1];
  if (binary !== undefined)
    return `\`0b${binary}\` is no number here: write \`0x${BigInt(`0b${binary}`).toString(16)}\``;
  if (element !== undefined) return `\`${element}\` cannot stand here`;
  const directive = /^\w+ does not recognize the (\S+) directive\.$/.exec(said)?.[1];
  if (directive !== undefined) {
    const instead =
      dialect.id === "mips" && directive === ".quad" ? "two `.word`" : INSTEAD[directive];
    return `\`${directive}\` is no directive of ${dialect.tool.toUpperCase()}${instead ? `: write ${instead}` : ""}`;
  }
  const operands =
    /^"(.+)": Too (?:few|many) or incorrectly formatted operands\. Expected: (.*?)\s*$/.exec(said);
  if (operands) return `\`${operands[1]}\` has other operands: \`${operands[2]}\``;
  const name = nameOf(statement);
  const outside =
    /^"(.+)" is an out-of-range value$/.exec(said)?.[1] ??
    // A number, but of too many digits.
    /^"(-?(?:[1-9]\d*|0x[\da-f]+))" is not a valid integer constant or label$/i.exec(said)?.[1];
  if (outside !== undefined) {
    const range = Object.hasOwn(RANGES, name) ? RANGES[name] : undefined;
    return `\`${outside}\` does not fit here${range ? `: \`${name}\` takes ${range}` : ""}`;
  }
  const type = /^"(.+)": operand is of incorrect type$/.exec(said)?.[1];
  if (type !== undefined) {
    let instead = "";
    if (/^c[ft]c1$/.test(name) && /^\$\d+$/.test(type)) instead = `: write \`$f${type.slice(1)}\``;
    else if (dialect.id === "mips" && REGISTER.test(type))
      instead = `: a register is written \`$${type}\``;
    return `\`${type}\` cannot stand here${name ? `, as an operand of \`${name}\`` : ""}${instead}`;
  }
  for (const [pattern, plain] of PLAIN) if (pattern.test(said)) return said.replace(pattern, plain);
  const rest = said.replace(/"("[^"]*"|[^"]+)"/g, "`$1`").replace(/\.\s*$/, "");
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** What the address of a load or a store has to be a multiple of, by the instruction's name. */
function size(statement: string): string {
  const name = nameOf(statement);
  // RARS asks no more of 8 bytes, and in MIPS `ld` is two instructions.
  if (/^(f?[ls]d|\w+\.d)$/.test(name) && !/^[ls]\.d$/.test(name)) return "4";
  const bytes = /^[ls]hu?$/.test(name) ? 2 : /^[ls](dc1|\.d)$/.test(name) ? 8 : 4;
  return `${bytes}, the bytes that \`${name}\` moves`;
}

/** Whether the simulator itself failed: what it says more is in words of Java's or JavaScript's. */
export const failed = (message: string) => /\b(Internal error|java|JavaScript)\b/.test(message);

/** The message of a program that a fault ended; `statement` is the text of its line. */
export function explainFault(
  { message: said, typed }: Extract<Outcome, { by: "fault" }>,
  statement: string,
  dialect: Dialect,
): string {
  const message = said
    .replace(/^Runtime exception at 0x[0-9a-f]+: /, "")
    .replace(/^Handler \w+ \w+: /, "");
  const name = nameOf(statement);
  const target = /^jump to 0x([0-9a-f]+)$/.exec(message)?.[1];
  if (target !== undefined && /^[eu]ret$/.test(name))
    return `\`${name}\` goes back to where an exception interrupted the program: 0x${target}, where no instruction is`;
  if (target !== undefined)
    return /^0+$/.test(target) && dialect.returns.test(statement)
      ? `\`${dialect.back}\` goes to the address in \`${dialect.link}\`, which is 0: end a program with ${dialect.exit}`
      : `This goes to 0x${target}, where no instruction is`;
  const outside = /^(?:.* )?address out of range (0x[0-9a-f]+)$/i.exec(message)?.[1];
  if (outside !== undefined)
    return outside.startsWith("0xffff")
      ? `${outside} is where RARS and MARS have a keyboard and a display, which are not here`
      : `Nothing is at the address ${outside}`;
  const aligned = /(?:not aligned|crosses word boundary).* (0x[0-9a-f]+)$/i.exec(message)?.[1];
  if (aligned !== undefined) return `The address ${aligned} is no multiple of ${size(statement)}`;
  if (/text segment/i.test(message))
    return "A program here can neither read nor change its own instructions";
  const call = /^invalid or unimplemented syscall service: (-?\d+)/.exec(message)?.[1];
  if (call !== undefined) return `There is no system call ${call}`;
  const wanted = /^invalid (integer|float|double|char) input/.exec(message)?.[1];
  if (wanted !== undefined)
    return `The program reads ${wanted === "integer" ? "a whole number from -2147483648 to 2147483647" : "a number"}, alone on its line, and this line is ${typed ? `\`${typed}\`` : "empty"}`;
  if (/^arithmetic overflow$/.test(message))
    return "The result does not fit in 32 bits, and this instruction checks that; the one with `u` does not";
  if (/^break instruction executed/.test(message))
    return /^(div|rem)/.test(name)
      ? "This divides by 0"
      : /^mulou?$/.test(name)
        ? "The product does not fit in 32 bits, and this instruction checks that; `mul` does not"
        : "`break` ended the program";
  if (/^trap$/.test(message)) return "The condition of this trap holds, which ends the program";
  if (/exceeds available heap storage/.test(message)) return "There is not so much memory left";
  if (/^all registers must be even-numbered|must be even-numbered$/.test(message))
    return "A number of 64 bits is in two registers, of which the first has an even number: `$f0`, `$f2`, …";
  if (/^Upper bound of range/.test(message))
    return `The upper bound in \`${dialect.id === "mips" ? "$a1" : "a1"}\` has to be 1 or more`;
  if (failed(message)) return `${dialect.tool.toUpperCase()} itself failed here, and says no more`;
  const plain = message.replace(/ \(syscall (\d+)\)$/, " (system call $1)");
  return plain.charAt(0).toUpperCase() + plain.slice(1);
}
