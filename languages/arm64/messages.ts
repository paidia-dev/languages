/**
 * LLVM's messages for the reader, with what to write instead where that can be
 * said. An instruction of A64 that ASim does not run is told apart from a name
 * that is no instruction.
 */
import { help } from "./instructions.ts";

/** What to write in place of a directive ASim's own assembler has and this one does not. */
const DIRECTIVES: Record<string, string> = {
  ".breakpoint": "write `brk #0`",
  ".averify": "the panel with the machine code shows each word",
};

/**
 * Instructions of A64 that are not integer arithmetic, a load, a store or a
 * branch: floating point and vectors, atomics and exclusives, barriers, hints,
 * pointer authentication, system instructions.
 */
const MISSING: [names: RegExp, what: string][] = [
  [
    /^(ld|st)(a|l|x|ax|lx|la)?(x|r|xr|xp|axr|axp|lxr|lxp|ar|lr|apr|apur|lur)[bh]?$/,
    "atomic loads and stores",
  ],
  [
    /^((ld|st)(add|clr|eor|set|[su]max|[su]min)|cas|casp|swp)(a|l|al)?[bh]?$/,
    "atomic loads and stores",
  ],
  [
    /^(dmb|dsb|isb|sb|clrex|wfe|wfi|sev|sevl|yield|hint|prfm|prfum|bti|csdb|esb)$/,
    "barriers and hints",
  ],
  [/^(pac|aut|xpac|br[ka]a|blra|reta|erreta)\w*$/, "pointer authentication"],
  [/^(sys|sysl|at|dc|ic|tlbi|hvc|smc|eret|dcps[123]|drps|smstart|smstop)$/, "system instructions"],
  [
    /^(crc32\w+|rmif|setf(8|16)|cfinv|adds?g|subp?g|st[2z]*g|ldg|irg|gmi|abs|cnt|ctz|[su](min|max))$/,
    "the later extensions",
  ],
  [/^(ldtr|sttr)\w*$/, "loads and stores for an operating system"],
  [/^(ldnp|stnp)$/, "hints to the caches"],
];

/** The bytes of one value of a directive. */
const SIZE_OF: Record<string, number> = {
  ".byte": 1,
  ".hword": 2,
  ".short": 2,
  ".word": 4,
  ".long": 4,
  ".int": 4,
  ".quad": 8,
  ".xword": 8,
};

/** What to say of a number where a label is usual: here and in GNU's assembler, that is what it is. */
export const DISTANCE =
  "A plain number here is a distance from this instruction, not an address: write a label, or `. + 8` for a distance";

/** What to say of a number LLVM learns too late for that: a name defined after its use, `end - start`. */
const ADDRESS =
  "This number is not known yet at this line, and so it is an address; a known one is a distance: write a label, or `. + 8` for a distance";

/** The last line where there are too many. */
export const MORE = "There are more problems than these, and only the first are shown";

/** The number of macOS's `svc`, which Linux does not look at. */
export const MACOS_SVC = 0x80;
/** What to say of it. */
export const MACOS =
  "`svc #0x80` with a number in `x16` calls macOS, which is not here. Linux's `read` (63), `write` (64) and `exit` (93) are: `svc #0` with that number in `x8`";

/** The instruction or directive a statement starts with, in small letters. */
const nameOf = (statement: string) => /^[.\w]+/.exec(statement)?.[0].toLowerCase() ?? "";

/** What to say of an instruction LLVM assembles, in the form it calls `form`, that ASim does not run. */
export function notRun(statement: string, form: string): string {
  const name = nameOf(statement);
  if (form.startsWith("MRS ") || form.startsWith("MSR"))
    return "The system registers here are `console`, `cycles` (to read) and `nzcv`";
  const known = help(name);
  const vector = VECTOR.exec(statement)?.[0];
  if (known && vector)
    return `\`${vector}\` is a register for floating point and vectors, which do not run here`;
  // A macro's use, or a repetition.
  if (name.startsWith(".") || (known === undefined && !mnemonic(name)))
    return `This makes an instruction that does not run here: ASim, which runs the program, has the integer instructions of A64 (LLVM calls it ${form})`;
  const what = MISSING.find(([names]) => names.test(name))?.[1] ?? "floating point and vectors";
  return known
    ? `This form of \`${name}\` does not run here`
    : `\`${name}\` does not run here: ASim, which runs the program, has the integer instructions of A64, without ${what}`;
}

/** Whether `name` looks like an instruction this file knows of. */
const mnemonic = (name: string) =>
  MISSING.some(([names]) => names.test(name)) ||
  /^(f[a-z]+\d*[a-z]*|[su]cvtf|[su]?(add|min|max)l?[vp]|dup|ins|movi|mvni|[su]mov|cnt|ext|tb[lx]|zip[12]|uzp[12]|trn[12]|(ld|st)[1-4]r?|(ld|st)n?p|addp|pmull?2?|cm(eq|ge|gt|hi|hs|le|lt|tst)|[su]?r?sh[lr]|[su]dot|bsl|bif|bit|xtn2?|aes\w+|sha\w+)$/.test(
    name,
  );

/** A register for floating point or vectors, as an operand. */
const VECTOR = /(?<=[\s,{[])(?:[bhsdq]\d+|v\d+(?:\.\w+)?)(?![\w.])/i;

/** What LLVM says, with `from 0 to 63` for `in range [0, 63]` and without the full stop. */
const ranges = (said: string) =>
  said.replace(/in range \[(-?\d+), (-?\d+)\]/g, "from $1 to $2").replace(/\.$/, "");

const NUMBER = /^#?-?\d/;

/** Whether a statement names registers of both sizes. */
const mixed = (statement: string) => {
  const operands = statement.replace(/^\S+/, "");
  return /\bw(\d+|zr|sp)\b/i.test(operands) && /\bx(\d+|zr)\b/i.test(operands);
};

const SIZES =
  "`x0` and `w0` are one register: `x` all 64 bits, `w` the low 32. The operands of one instruction have one size, but where it says how a `w` is widened: `add x0, x1, w2, sxtw`";

/**
 * A message of LLVM for the reader. `marked` is the text it points at,
 * `statement` the statement that holds it. `whole`: it is about all of the
 * statement.
 */
export function explain(
  said: string,
  marked: string,
  statement: string,
): { message: string; whole?: boolean } {
  const name = nameOf(statement);
  const forms = help(name)?.forms.map((form) => `\`${form}\``) ?? [];
  const shape = forms.length > 0 ? `: ${forms.join(", ")}` : "";

  if (said.startsWith("unrecognized instruction mnemonic")) {
    const near = (/did you mean: (.*)\?/.exec(said)?.[1] ?? "")
      .split(", ")
      .filter((n) => help(n))
      .slice(0, 3);
    const instead =
      near.length > 0 ? `. Did you mean ${near.map((n) => `\`${n}\``).join(", ")}?` : "";
    return {
      message: `\`${marked}\` is no instruction of A64, and no macro of this text${instead}`,
    };
  }
  if (said.startsWith("instruction requires")) return { message: notRun(statement, said) };
  if (said === "unknown directive") {
    const instead = DIRECTIVES[name];
    return {
      message: `\`${marked}\` is no directive of LLVM's assembler${instead ? `: ${instead}` : ""}`,
    };
  }
  const missing = /^undefined symbol '(.*)'$/.exec(said)?.[1];
  if (missing) return { message: `Nothing here is called \`${missing}\`` };
  const twice = /^(?:symbol '(.*)' is already defined|redefinition of '(.*)')/.exec(said);
  if (twice) {
    // Its line has another number for the reader where the page has a setup.
    return { message: `\`${twice[1] ?? twice[2]}\` is already defined` };
  }
  const apart = /^section '(.*)' is not in the memory: (a[wx])$/.exec(said);
  if (apart)
    return {
      message: `This section has no ${/,\s*"[^"]/.test(statement) ? "flag `a`" : "flags"}, so it is not in the memory: write \`.section ${/\s/.test(apart[1] ?? "") ? `"${apart[1]}"` : apart[1]}, "${apart[2]}"\``,
    };
  if (/^expected (readable|writable) system register/.test(said))
    return { message: notRun(statement, "MRS ") };
  if (said === "a number as an address") return { whole: true, message: ADDRESS };
  if (said === "too many uses")
    return {
      whole: true,
      message: "More than 20,000 uses of macros and repetitions (`msr` and `mrs` count too)",
    };
  if (/target is not (32-bit )?aligned|not sufficiently aligned|improper alignment/.test(said))
    return {
      whole: true,
      message: /^(b|bl|b\..*|[ct]bn?z)$/.test(name)
        ? `\`${name}\` goes only to addresses that are a multiple of 4: put \`.align 2\` before the label`
        : `\`${name}\` reaches only addresses that are a multiple of the size it loads: put \`.balign 8\` before the label`,
    };
  if (name === "mov" && said.startsWith("fixup value out of range")) {
    const names = statement.replace(/^[^,]*,/, "").match(/(?<![\w.$])[a-z_.$][\w.$]*/gi) ?? [];
    const what = [...new Set(names)].map((n) => `\`${n}\``).join(" and ") || "it";
    return {
      whole: true,
      message: `\`mov\` takes a constant that is defined after it only from -65535 to 65535: define ${what} before`,
    };
  }
  if (said === "fixup value out of range" || / is out of range of /.test(said))
    return {
      whole: true,
      message:
        name === "adr"
          ? "This is more than 1 MiB away, which `adr` does not reach: write `adrp x0, name` and `add x0, x0, :lo12:name`"
          : SIZE_OF[name]
            ? `This address does not fit in the ${SIZE_OF[name]} bytes of \`${name}\``
            : `This is too far away for \`${name}\``,
    };
  if (said.startsWith("unpredictable"))
    return {
      whole: true,
      message: said.includes("writeback")
        ? "The processor's manual leaves open what this does: the register that moves is also loaded or stored"
        : "The processor's manual leaves open what this does: both registers are the same",
    };
  if (said === "invalid fixup for movz/movk instruction")
    return {
      message: `\`${marked}\` is an address, not a constant: write \`adr x0, name\`, or \`ldr x0, =name\``,
    };
  if (
    said === "out of range literal value" ||
    said === "literal value out of range for directive"
  ) {
    const size = SIZE_OF[name] ?? 0;
    const larger = [".hword", ".word", ".quad"].filter((n) => (SIZE_OF[n] ?? 0) > size);
    const of = size ? `the ${size} byte${size > 1 ? "s" : ""} of \`${name}\`` : "its place";
    const instead = size ? larger.map((n) => `\`${n}\` has ${SIZE_OF[n]}`).join(", ") : "";
    return { message: `\`${marked}\` does not fit in ${of}${instead ? `: ${instead}` : ""}` };
  }
  if (said === "1-byte data relocations not supported" || said === "too few bytes for an address")
    return { message: "An address does not fit here: `.word` and `.quad` hold one" };
  if (said.startsWith("Cannot represent a difference across sections"))
    return {
      message:
        "These two are in different sections, so the assembler does not know how far apart they are: let the program subtract their addresses",
    };
  if (said === "expected relocatable expression")
    return {
      message:
        "The assembler cannot compute this. To an address it adds and subtracts, and nothing else; it divides by no 0",
    };
  if (/^Unsupported aarch64 relocation|unsupported edge kind/.test(said))
    return {
      whole: true,
      message:
        "This part of an address does not link here: write `adr x0, name`, or `ldr x0, =name`",
    };
  if (said.startsWith("unmatched .ifs")) return { message: "An `.if` before this has no `.endif`" };
  const open = /^no matching '\.(endmacro|endr)'/.exec(said)?.[1];
  if (open) return { message: `This has no \`${open === "endr" ? ".endr" : ".endm"}\`` };
  if (said === "the program is too large")
    return {
      whole: true,
      message: "The program is too large: its code and data have 16 MiB at most",
    };
  if (said.startsWith("Could not find"))
    return { message: "There are no other files to read here" };
  if (said.startsWith("macros cannot be nested"))
    return {
      whole: true,
      message: "Macros use each other 20 deep here, and that is the limit: is there no end to it?",
    };
  if (said === "invalid condition code")
    return {
      message: `\`${marked}\` is no condition: \`eq\`, \`ne\`, \`lt\`, \`ge\` and others are`,
    };

  if (/,\s*$/.test(statement) && /unexpected token|unknown token|invalid operand/.test(said))
    return { whole: true, message: "An operand is missing after the last comma" };
  if (
    /^(too few operands|invalid operand|expected compatible register|expected '|index must|immediate must)/.test(
      said,
    )
  ) {
    const zero = /\b([wx]zr)\b.*,\s*[wx]\w+\s*,\s*([su]xt[bhwx])/i.exec(statement);
    if (zero)
      return {
        whole: true,
        message: `\`${zero[1]}\` cannot stand here: with \`${zero[2]}\`, its place is for \`sp\``,
      };
    // The sizes are the likelier mistake than what LLVM's nearest form lacks.
    if (
      /^(add|sub|cm[pn]|and|orr|orn|eor|eon|bic|tst|mul|madd|msub|[su]div|cs|cc|ls|as|ro|mov$|neg)/.test(
        name,
      ) &&
      mixed(statement)
    )
      return { whole: true, message: SIZES };
    if (/^\d*[bhsdqv]\d+(\.\w+)?$/i.test(marked))
      return {
        message: `\`${marked}\` is a register for floating point and vectors, which do not run here`,
      };
    if (said.startsWith("too few") || (marked === statement && said.startsWith("invalid operand")))
      return { whole: true, message: `An operand is missing or has another form${shape}` };
    const narrow = /^mov\s+(w\d+)/i.exec(statement)?.[1];
    if (/logical immediate$/.test(said) && (/^#?[-\d]/.test(marked) || name === "mov"))
      return {
        message:
          name === "mov"
            ? `\`mov\` cannot make this constant in one instruction${narrow ? `, or it does not fit in the 32 bits of \`${narrow}\`` : ""}: write \`ldr ${narrow ?? "x0"}, =value\`, or build it with \`movz\` and \`movk\``
            : `\`${name}\` holds only constants whose ones are one run, repeated at equal steps: put this one in a register first`,
      };
    if (/^index must/.test(said) && /^(ld|st)/.test(name) && NUMBER.test(marked)) {
      // LLVM names one of the two ranges a single load or store without `!` has.
      const single = /^(ld|st)r/.test(name) && !/\]\s*[!,]/.test(statement);
      const other = said.includes("multiple")
        ? ", or any from -256 to 255"
        : `, or from 0 up a multiple of the size \`${name}\` moves`;
      return {
        message: `${ranges(said).replace("index", "The offset").replace("an integer ", "")}${single ? other : ""}`,
      };
    }
    if (said.startsWith("immediate must be an integer") && NUMBER.test(marked))
      return { message: ranges(said).replace("immediate must be an integer", "This must be") };
    if (/^expected compatible register, symbol or integer/.test(said) && NUMBER.test(marked))
      return {
        message: `A constant here is ${/from \S+ to \S+/.exec(ranges(said))?.[0]}: put this one in a register first`,
      };
    if (said.startsWith("invalid operand"))
      return { message: `\`${marked}\` cannot stand here${shape}` };
  }
  if (said === "unknown token in expression" || said.startsWith("unexpected token"))
    return { message: `\`${marked}\` cannot stand here. A comment starts with \`//\`` };
  const plain = ranges(said);
  return { message: plain.charAt(0).toUpperCase() + plain.slice(1) };
}
