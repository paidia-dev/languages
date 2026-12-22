/**
 * What the editor says of the words of LLVM IR that LLVM's language reference (reference.ts) has no
 * entry for: types, constants, comparisons, the flags that make a result poison, and the words a
 * module is written with.
 */

const signed = (what: string) => `Whether the first operand is ${what} the second, both signed.`;
const unsigned = (what: string) =>
  `Whether the first operand is ${what} the second, both unsigned.`;
const ordered = (what: string) =>
  `True if neither operand is a NaN and the first ${what} the second.`;
const unordered = (what: string) => `True if an operand is a NaN or the first ${what} the second.`;

const POISON =
  "Poison is no value: what is computed from it is poison too, and a branch on it, an access through it or a division by it is undefined behaviour.";

export const GLOSSARY: Record<string, string> = {
  // Types.
  ptr: "The type of pointers. It does not say what it points to: each `load`, `store`, `getelementptr` and `call` names that type itself.",
  void: "No value: the result of a function that returns none.",
  half: "A 16-bit floating-point number (IEEE 754).",
  bfloat: "A 16-bit floating-point number with the exponent of a `float`.",
  float: "A 32-bit floating-point number (IEEE 754).",
  double: "A 64-bit floating-point number (IEEE 754).",
  fp128: "A 128-bit floating-point number (IEEE 754).",
  x86_fp80:
    "The 80-bit floating-point number of x86 processors. WebAssembly has none: a program with it does not run here.",
  label: "A basic block, as a branch names it.",
  metadata: "Metadata as an operand, for an intrinsic function.",
  token: "A value that only ties instructions together: it cannot be stored or chosen by a `phi`.",
  opaque: "A structure whose content is not known.",
  vscale: "The number that a scalable vector's length is multiplied with, unknown to the text.",
  addrspace: "The address space of a pointer or a variable, by its number.",
  // Constants.
  true: "The `i1` 1.",
  false: "The `i1` 0.",
  null: "The pointer to nothing. An access through it is undefined behaviour.",
  zeroinitializer: "Zero in every part of the type.",
  splat: "A vector with the same value in every element.",
  undef:
    "Any value of the type, and perhaps another one at each use: LLVM may choose what suits it. New text uses `poison` or `freeze` instead.",
  poison: `A result that has no meaning, as of an \`add nsw\` that overflows. ${POISON}`,
  blockaddress: "The address of a basic block, for `indirectbr`.",
  // Flags whose promise, if it is broken, makes the result poison.
  nsw: `No signed wrap: a promise that the result, taken as signed, fits its type. If it does not, the result is poison. ${POISON}`,
  nuw: `No unsigned wrap: a promise that the result, taken as unsigned, fits its type. If it does not, the result is poison. ${POISON}`,
  nusw: `No unsigned-signed wrap: a promise that the address, with the offset taken as signed, does not wrap. If it does, the result is poison. ${POISON}`,
  exact: `A promise that nothing is lost: a division without a remainder, a shift that drops only zeros. If it is broken, the result is poison. ${POISON}`,
  inbounds: `A promise that the address stays inside the object it points into, or just after its end. If it does not, the result is poison. ${POISON}`,
  inrange: "A promise about the part of an object that is accessed through the address.",
  disjoint: `A promise that the operands have no bit in common: the \`or\` is then an \`add\` too. If they have, the result is poison. ${POISON}`,
  nneg: `A promise that the operand is not negative. If it is, the result is poison. ${POISON}`,
  samesign: `A promise that both operands have the same sign. If they have not, the result is poison. ${POISON}`,
  // Comparisons: `icmp`, then `fcmp`.
  eq: "Whether both operands are equal.",
  ne: "Whether the operands differ.",
  sgt: signed("greater than"),
  sge: signed("greater than or equal to"),
  slt: signed("less than"),
  sle: signed("less than or equal to"),
  ugt: unsigned("greater than"),
  uge: unsigned("greater than or equal to"),
  ult: unsigned("less than"),
  ule: unsigned("less than or equal to"),
  oeq: ordered("equals"),
  one: ordered("differs from"),
  ogt: ordered("is greater than"),
  oge: ordered("is greater than or equal to"),
  olt: ordered("is less than"),
  ole: ordered("is less than or equal to"),
  ord: "True if neither operand is a NaN.",
  ueq: unordered("equals"),
  une: unordered("differs from"),
  uno: "True if an operand is a NaN.",
  // The words of a module.
  define: "Starts a function with its body.",
  declare: "Names a function that is defined elsewhere, as those of the C library are.",
  global: "A variable of the module. `@name` is its address, a pointer.",
  constant: "A variable of the module that is never written. `@name` is its address, a pointer.",
  type: "Gives a structure a name: `%pair = type { i32, i32 }`.",
  alias: "Another name for a function or a variable.",
  target:
    "What the module is compiled for: `target triple` and `target datalayout`. Here a program always runs as WebAssembly, with its variables in memory as this says.",
  triple: "The processor, vendor and system the module is for.",
  datalayout: "The sizes and alignments of types, and the order of bytes.",
  source_filename: "The name of the file the module was made from.",
  attributes:
    "A group of attributes that functions share by its number: `attributes #0 = { nounwind }`.",
  unnamed_addr: "The address does not matter, only the content: equal ones may become one.",
  local_unnamed_addr: "The address does not matter inside this module.",
  thread_local: "Each thread has a copy of its own.",
  section: "The section of the object file.",
  comdat: "Of several copies in different modules, the linker keeps one.",
  personality: "The function that decides, for an exception, where it is caught.",
  ccc: "C's calling convention, the one without a word.",
  fastcc:
    "A calling convention of LLVM's own, for calls inside a module: it passes what it can in registers.",
  coldcc:
    "A calling convention for functions that are rarely called: the caller keeps its registers.",
  gc: "The garbage collector the function works with.",
  distinct: "A metadata node that is never merged with an equal one.",
  // Words of single instructions.
  to: "What comes before is converted to the type, or continues at the label, after it.",
  tail: "The call may reuse the caller's stack frame.",
  musttail: "The call must reuse the caller's stack frame: LLVM refuses the module if it cannot.",
  notail: "The call must not reuse the caller's stack frame.",
  volatile: "The access happens as written: it is not removed, repeated or moved past another one.",
  atomic: "The access is one step for other threads.",
  syncscope: "Which threads the access is ordered with.",
  unwind: "Where the function goes on if the call throws an exception.",
  cleanup: "The landing pad also runs when no clause catches the exception.",
  asm: "Assembly of the target's processor. Here that is WebAssembly's.",
  sideeffect: "The assembly does something that LLVM cannot see.",
};
