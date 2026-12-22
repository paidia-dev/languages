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
  [/^"(.+)" is an out-of-range value$/, "`$1` does not fit here"],
  [
    /^"(.+)" is out-of-range for a signed value and possibly truncated$/,
    "`$1` does not fit here: only its low bits are stored",
  ],
  [
    /^value (\S+) is out-of-range and truncated to (\S+)$/,
    "This does not fit here: $2 is stored, the low bits of $1",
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

/** An assembler's message for the reader; `statement` is the text of its line. */
export function explain(said: string, statement: string, dialect: Dialect): string {
  // It repeats the line.
  const element = /\nInvalid language element: ([^\n]*)$/.exec(said)?.[1];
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
  const type = /^"(.+)": operand is of incorrect type$/.exec(said)?.[1];
  if (type !== undefined) {
    const name = /^\s*(?:[\w.$]+\s*:\s*)?([\w.]+)/.exec(statement)?.[1];
    return `\`${type}\` cannot stand here${name ? `, as an operand of \`${name}\`` : ""}`;
  }
  for (const [pattern, plain] of PLAIN) if (pattern.test(said)) return said.replace(pattern, plain);
  const rest = said.replace(/"([^"]+)"/g, "`$1`").replace(/\.\s*$/, "");
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** What the address of a load or a store has to be a multiple of, by the instruction's name. */
function size(statement: string): string {
  const name = /^\s*(?:[\w.$]+\s*:\s*)?([\w.]+)/.exec(statement)?.[1] ?? "";
  // RARS asks no more of 8 bytes, and in MIPS `ld` is two instructions.
  if (/^(f?[ls]d|\w+\.d)$/.test(name) && !/^[ls]\.d$/.test(name)) return "4";
  const bytes = /^[ls]hu?$/.test(name) ? 2 : /^[ls](dc1|\.d)$/.test(name) ? 8 : 4;
  return `${bytes}, the bytes that \`${name}\` moves`;
}

/** The message of a program that a fault ended; `statement` is the text of its line. */
export function explainFault(
  { message: said, typed }: Extract<Outcome, { by: "fault" }>,
  statement: string,
  dialect: Dialect,
): string {
  const message = said
    .replace(/^Runtime exception at 0x[0-9a-f]+: /, "")
    .replace(/^Handler \w+ \w+: /, "");
  const target = /^jump to 0x([0-9a-f]+)$/.exec(message)?.[1];
  if (target !== undefined)
    return /^0+$/.test(target)
      ? `\`${dialect.back}\` goes back to a caller, and there is none: end a program with ${dialect.exit}`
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
    return `The program reads ${wanted === "integer" ? "a whole number from -2147483648 to 2147483647" : "a number"}, alone on its line, and this line is \`${typed ?? ""}\``;
  if (/^arithmetic overflow$/.test(message))
    return "The result does not fit in 32 bits, and this instruction checks that; the one with `u` does not";
  if (/^break instruction executed/.test(message))
    return /^\s*(?:[\w.$]+\s*:\s*)?(div|rem)/.test(statement)
      ? "This divides by 0"
      : /^\s*(?:[\w.$]+\s*:\s*)?mulou?\b/.test(statement)
        ? "The product does not fit in 32 bits, and this instruction checks that; `mul` does not"
        : "`break` ended the program";
  if (/^trap$/.test(message)) return "The condition of this trap holds, which ends the program";
  if (/exceeds available heap storage/.test(message)) return "There is not so much memory left";
  if (/^all registers must be even-numbered|must be even-numbered$/.test(message))
    return "A number of 64 bits is in two registers, of which the first has an even number: `$f0`, `$f2`, …";
  const plain = message.replace(/ \(syscall (\d+)\)$/, " (system call $1)");
  return plain.charAt(0).toUpperCase() + plain.slice(1);
}
