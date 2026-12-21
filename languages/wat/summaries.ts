/**
 * One line on what an instruction does, in this package's own words, by its
 * name: the numeric instructions from their type and operation, the others
 * from a table. instructions.ts gives every instruction of the standard one,
 * and fails when this module has none for it.
 */

/** Instructions with one name each. */
const ONE: Record<string, string> = {
  unreachable: "Traps: this point must not be reached.",
  nop: "Does nothing.",
  block: "Begins a block. A branch to its label leaves it, after its `end`.",
  loop: "Begins a loop. A branch to its label starts it again; without one it ends.",
  if: "Takes an `i32` and runs its first arm if it is not zero, else the arm after `else`.",
  else: "Begins the arm of an `if` that runs when the condition is zero.",
  end: "Ends a block, a loop, an `if` or a function.",
  throw: "Throws an exception with the given tag, its values taken from the stack.",
  throw_ref: "Throws the exception of an `exnref` again.",
  try_table:
    "Begins a block with handlers: an exception thrown inside branches to the label of the first `catch` that matches.",
  br: "Branches to a label: out of a block, or back to the start of a loop.",
  br_if: "Takes an `i32` and branches to the label if it is not zero.",
  br_table:
    "Takes an `i32` and branches to the label at that index, or to the last one when the index is past the others.",
  br_on_null: "Branches to the label if the reference is null; otherwise leaves it, not null.",
  br_on_non_null: "Branches to the label with the reference if it is not null; otherwise drops it.",
  br_on_cast: "Branches to the label if the reference has the second type, with that type.",
  br_on_cast_fail: "Branches to the label if the reference does not have the second type.",
  return: "Returns from the function with the values on the stack.",
  call: "Calls a function, its arguments taken from the stack.",
  call_ref: "Calls the function of a reference. Traps on null.",
  call_indirect:
    "Calls the function at an index of a table. Traps if there is none, or if it has another type.",
  return_call: "Calls a function in place of this one: a tail call, which grows no stack.",
  return_call_ref: "Tail-calls the function of a reference. Traps on null.",
  return_call_indirect: "Tail-calls the function at an index of a table.",
  drop: "Takes a value and forgets it.",
  select: "Takes two values and an `i32`: leaves the first if it is not zero, else the second.",
  "local.get": "The value of a local or a parameter.",
  "local.set": "Takes a value and stores it in a local.",
  "local.tee": "Stores the value in a local and leaves it on the stack.",
  "global.get": "The value of a global.",
  "global.set": "Takes a value and stores it in a mutable global.",
  "table.get": "The element of a table at an index. Traps past its end.",
  "table.set": "Stores a reference in a table at an index. Traps past its end.",
  "table.size": "How many elements a table has.",
  "table.grow":
    "Grows a table by a number of elements, each the given reference; leaves its old size, or -1.",
  "table.fill": "Stores one reference in a run of a table's elements.",
  "table.copy": "Copies a run of elements from one table to another or within one.",
  "table.init": "Copies a run of elements from an element segment to a table.",
  "elem.drop": "Empties an element segment, which is not needed any more.",
  "memory.size": "The size of a memory in pages of 64 KiB.",
  "memory.grow": "Grows a memory by a number of pages; leaves its old size in pages, or -1.",
  "memory.fill": "Sets a run of a memory's bytes to one value.",
  "memory.copy": "Copies a run of bytes from one memory to another or within one.",
  "memory.init": "Copies a run of bytes from a data segment to a memory.",
  "data.drop": "Empties a data segment, which is not needed any more.",
  "ref.null": "The null reference of a heap type.",
  "ref.is_null": "1 if the reference is null, else 0.",
  "ref.func": "A reference to a function.",
  "ref.eq": "1 if the two references are the same object, else 0.",
  "ref.as_non_null": "The reference, as one that is not null. Traps on null.",
  "ref.test": "1 if the reference has the type, else 0.",
  "ref.cast": "The reference as one of the type. Traps if it does not have it.",
  "ref.i31": "A reference that holds the low 31 bits of an `i32`, without allocating.",
  "i31.get_s": "The 31 bits of an `i31ref`, as a signed number.",
  "i31.get_u": "The 31 bits of an `i31ref`, as an unsigned number.",
  "struct.new": "A new struct, its fields taken from the stack.",
  "struct.new_default": "A new struct, each field its type's default (zero or null).",
  "struct.get": "A field of a struct. Traps on null.",
  "struct.get_s": "A packed field of a struct, extended with its sign. Traps on null.",
  "struct.get_u": "A packed field of a struct, extended with zeros. Traps on null.",
  "struct.set": "Stores a value in a mutable field of a struct. Traps on null.",
  "array.new": "A new array of a length, each element the given value.",
  "array.new_default": "A new array of a length, each element its type's default (zero or null).",
  "array.new_fixed": "A new array of the given number of values from the stack.",
  "array.new_data": "A new array, its elements read from a data segment.",
  "array.new_elem": "A new array, its elements taken from an element segment.",
  "array.get": "The element of an array at an index. Traps on null and past its end.",
  "array.get_s": "A packed element of an array, extended with its sign.",
  "array.get_u": "A packed element of an array, extended with zeros.",
  "array.set": "Stores a value in an array at an index. Traps on null and past its end.",
  "array.len": "The length of an array. Traps on null.",
  "array.fill": "Stores one value in a run of an array's elements.",
  "array.copy": "Copies a run of elements from one array to another or within one.",
  "array.init_data": "Copies a run of elements from a data segment to an array.",
  "array.init_elem": "Copies a run of elements from an element segment to an array.",
  "any.convert_extern": "A reference of the host as an `anyref`.",
  "extern.convert_any": "A reference as an `externref`, which the host can hold.",
  "v128.const": "A constant vector of 128 bits, given as lanes.",
  "v128.not": "Every bit of the vector inverted.",
  "v128.and": "The bits set in both vectors.",
  "v128.andnot": "The bits set in the first vector and not in the second.",
  "v128.or": "The bits set in either vector.",
  "v128.xor": "The bits set in just one of the vectors.",
  "v128.bitselect":
    "Bits of the first vector where the third has a 1, of the second where it has a 0.",
  "v128.any_true": "1 if any bit of the vector is set, else 0.",
  "v128.load": "Reads 128 bits from a memory. Traps past its end.",
  "v128.store": "Writes 128 bits to a memory. Traps past its end.",
  "i8x16.shuffle": "Picks 16 of the 32 bytes of two vectors, by indices given in the text.",
  "i8x16.swizzle": "Picks bytes of the first vector by the indices in the second; 0 past 15.",
  "i8x16.relaxed_swizzle": "As `i8x16.swizzle`; for an index past 15 the engine decides.",
  "i8x16.popcnt": "How many bits are set, in each lane.",
  "i16x8.q15mulr_sat_s": "Multiplies lanes as fixed-point numbers (Q15), rounded and saturated.",
  "i16x8.relaxed_q15mulr_s":
    "As `i16x8.q15mulr_sat_s`; for -32768 times itself the engine decides.",
  "i32x4.dot_i16x8_s": "Multiplies pairs of 16-bit lanes and adds each two neighbours.",
  "i16x8.relaxed_dot_i8x16_i7x16_s":
    "Multiplies pairs of 8-bit lanes and adds each two neighbours; lanes past 7 bits in the second are the engine's to decide.",
  "i32x4.relaxed_dot_i8x16_i7x16_add_s":
    "As `i16x8.relaxed_dot_i8x16_i7x16_s`, its neighbours added, and the third vector added to that.",
};

/** Operations on integers; `L` is "of each lane" of a vector or nothing. */
const INTEGER: Record<string, string> = {
  clz: "How many zero bits lead.",
  ctz: "How many zero bits trail.",
  popcnt: "How many bits are set.",
  abs: "The absolute value.",
  neg: "The number negated.",
  add: "The sum, wrapped on overflow.",
  sub: "The first minus the second, wrapped on overflow.",
  mul: "The product, wrapped on overflow.",
  div_s: "The signed quotient, rounded toward zero. Traps on zero, and on overflow.",
  div_u: "The unsigned quotient, rounded down. Traps on zero.",
  rem_s: "The signed remainder, with the sign of the dividend. Traps on zero.",
  rem_u: "The unsigned remainder. Traps on zero.",
  and: "The bits set in both.",
  or: "The bits set in either.",
  xor: "The bits set in just one.",
  shl: "Shifted left, by the count modulo the width.",
  shr_s: "Shifted right with the sign, by the count modulo the width.",
  shr_u: "Shifted right with zeros, by the count modulo the width.",
  rotl: "Rotated left.",
  rotr: "Rotated right.",
  eqz: "1 if it is zero, else 0.",
  eq: "Whether they are equal.",
  ne: "Whether they differ.",
  lt_s: "Whether the first is less, signed.",
  lt_u: "Whether the first is less, unsigned.",
  gt_s: "Whether the first is greater, signed.",
  gt_u: "Whether the first is greater, unsigned.",
  le_s: "Whether the first is less or equal, signed.",
  le_u: "Whether the first is less or equal, unsigned.",
  ge_s: "Whether the first is greater or equal, signed.",
  ge_u: "Whether the first is greater or equal, unsigned.",
  min_s: "The smaller, signed.",
  min_u: "The smaller, unsigned.",
  max_s: "The greater, signed.",
  max_u: "The greater, unsigned.",
  add_sat_s: "The sum, held in the signed range.",
  add_sat_u: "The sum, held in the unsigned range.",
  sub_sat_s: "The first minus the second, held in the signed range.",
  sub_sat_u: "The first minus the second, held in the unsigned range.",
  avgr_u: "The average, rounded up, unsigned.",
};

const FLOAT: Record<string, string> = {
  abs: "The absolute value.",
  neg: "The number negated.",
  ceil: "Rounded up to an integer.",
  floor: "Rounded down to an integer.",
  trunc: "Rounded toward zero to an integer.",
  nearest: "Rounded to the nearest integer, a tie to the even one.",
  sqrt: "The square root.",
  add: "The sum.",
  sub: "The first minus the second.",
  mul: "The product.",
  div: "The quotient; a division by zero gives an infinity or NaN.",
  min: "The smaller; NaN if either is NaN.",
  max: "The greater; NaN if either is NaN.",
  pmin: "The smaller as `b < a ? b : a` gives it.",
  pmax: "The greater as `a < b ? b : a` gives it.",
  relaxed_min: "The smaller; for NaN, and for zeros of both signs, the engine decides.",
  relaxed_max: "The greater; for NaN, and for zeros of both signs, the engine decides.",
  relaxed_madd: "The first times the second plus the third, rounded once or twice.",
  relaxed_nmadd: "The third minus the first times the second, rounded once or twice.",
  copysign: "The first with the sign of the second.",
  eq: "Whether they are equal; NaN equals nothing.",
  ne: "Whether they differ; NaN differs from everything.",
  lt: "Whether the first is less.",
  gt: "Whether the first is greater.",
  le: "Whether the first is less or equal.",
  ge: "Whether the first is greater or equal.",
};

const COMPARISON = /^(eq|ne|lt|gt|le|ge)(_[su])?$/;

const signed = (sign: string | undefined) => (sign === "_u" ? "unsigned" : "signed");
const aSigned = (sign: string | undefined) => (sign === "_u" ? "an unsigned" : "a signed");

/** The rules a name's part after the dot matches, of a scalar type or a vector's shape. */
const RULES: [RegExp, (type: string, m: RegExpExecArray) => string][] = [
  [/^const$/, (type) => `A constant \`${type}\`.`],
  [
    /^load$/,
    (type) => `Reads an \`${type}\` from a memory, little-endian. Traps past the memory's end.`,
  ],
  [
    /^load(\d+)(_[su])$/,
    (type, m) =>
      `Reads ${m[1]} bits from a memory, ${signed(m[2])}, as an \`${type}\`. Traps past the memory's end.`,
  ],
  [
    /^store$/,
    (type) => `Writes an \`${type}\` to a memory, little-endian. Traps past the memory's end.`,
  ],
  [
    /^store(\d+)$/,
    (_, m) => `Writes the low ${m[1]} bits to a memory. Traps past the memory's end.`,
  ],
  [
    /^load(\d+)x(\d+)(_[su])$/,
    (_, m) => `Reads ${m[2]} lanes of ${m[1]} bits, ${signed(m[3])}, each widened to twice that.`,
  ],
  [/^load(\d+)_splat$/, (_, m) => `Reads ${m[1]} bits and puts them in every lane.`],
  [/^load(\d+)_zero$/, (_, m) => `Reads ${m[1]} bits into the lowest lane, the others zero.`],
  [/^load(\d+)_lane$/, (_, m) => `Reads ${m[1]} bits into one lane, the others kept.`],
  [/^store(\d+)_lane$/, (_, m) => `Writes one lane of ${m[1]} bits to a memory.`],
  [/^wrap_i64$/, () => "The low 32 bits."],
  [/^extend_i32(_[su])$/, (_, m) => `Widened to 64 bits, ${signed(m[1])}.`],
  [/^extend(\d+)_s$/, (_, m) => `The low ${m[1]} bits, their sign extended.`],
  [
    /^trunc_(f\d+)(_[su])$/,
    (type, m) =>
      `The \`${m[1]}\` rounded toward zero to ${aSigned(m[2])} \`${type}\`. Traps on NaN and out of range.`,
  ],
  [
    /^trunc_sat_(f\d+(?:x\d+)?)(_[su])(_zero)?$/,
    (type, m) =>
      `The \`${m[1]}\` rounded toward zero to ${aSigned(m[2])} \`${type}\`; NaN gives 0, and what is out of range the nearest end${m[3] ? "; the two high lanes are zero" : ""}.`,
  ],
  [
    /^relaxed_trunc_(f\d+x\d+)(_[su])(_zero)?$/,
    (type, m) =>
      `As \`${type}.trunc_sat_${m[1]}${m[2]}${m[3] ?? ""}\`; for NaN and out of range the engine decides.`,
  ],
  [
    /^convert_(i\d+)(_[su])$/,
    (type, m) => `The ${signed(m[2])} \`${m[1]}\` as the nearest \`${type}\`.`,
  ],
  [
    /^convert_(low_)?(i\d+x\d+)(_[su])$/,
    (type, m) =>
      `The ${m[1] ? "two low " : ""}${signed(m[3])} lanes of an \`${m[2]}\` as the nearest \`${type}\`.`,
  ],
  [/^demote_(f64|f64x2_zero)$/, () => "The `f64` as the nearest `f32`."],
  [/^promote_(low_)?f32(x4)?$/, () => "The `f32` as an `f64`, exactly."],
  [/^reinterpret_(\w+)$/, (type, m) => `The bits of an \`${m[1]}\`, read as an \`${type}\`.`],
  [/^splat$/, () => "A vector with the number in every lane."],
  [/^extract_lane(_[su])?$/, (_, m) => `One lane${m[1] ? `, ${signed(m[1])}` : ""}.`],
  [/^replace_lane$/, () => "The vector with one lane replaced."],
  [/^all_true$/, () => "1 if no lane is zero, else 0."],
  [/^bitmask$/, () => "The top bit of each lane, as the bits of an `i32`."],
  [
    /^narrow_(i\d+x\d+)(_[su])$/,
    (_, m) =>
      `The lanes of two \`${m[1]}\`, halved in width and held in the ${signed(m[2])} range.`,
  ],
  [
    /^extend_(low|high)_(i\d+x\d+)(_[su])$/,
    (_, m) => `The ${m[1]} half of the \`${m[2]}\`'s lanes, widened, ${signed(m[3])}.`,
  ],
  [
    /^extmul_(low|high)_(i\d+x\d+)(_[su])$/,
    (_, m) =>
      `Multiplies the ${m[1]} halves of two \`${m[2]}\`, ${signed(m[3])}, without overflow.`,
  ],
  [
    /^extadd_pairwise_(i\d+x\d+)(_[su])$/,
    (_, m) => `Adds each two neighbouring lanes of an \`${m[1]}\`, ${signed(m[2])}, widened.`,
  ],
  [
    /^relaxed_laneselect$/,
    () =>
      "Lanes of the first vector where the third is all ones, of the second where it is zero; for a mix the engine decides.",
  ],
];

/** What the instruction `name` does, or `undefined` if this module does not know it. */
export function summarise(name: string): string | undefined {
  const known = ONE[name];
  if (known) return known;
  const parts = /^([if]\d+|[if]\d+x\d+|v128)\.(\w+)$/.exec(name);
  if (!parts) return undefined;
  const [, type = "", operation = ""] = parts;
  const vector = type.includes("x");
  const plain = (type.startsWith("f") ? FLOAT : INTEGER)[operation];
  if (plain) {
    if (vector)
      return `Lane by lane: ${plain.charAt(0).toLowerCase()}${plain.slice(1)}${
        COMPARISON.test(operation) ? " A lane that holds is all ones, else zero." : ""
      }`;
    return COMPARISON.test(operation)
      ? `1 or 0: ${plain.charAt(0).toLowerCase()}${plain.slice(1)}`
      : plain;
  }
  for (const [pattern, say] of RULES) {
    const found = pattern.exec(operation);
    if (found) return say(type, found);
  }
  return undefined;
}
