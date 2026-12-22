/**
 * Writes a text with each operation and intrinsic that WebAssembly has no instruction for: LLVM
 * makes a call of it, of the C library or of compiler-rt (llvm/include/llvm/IR/RuntimeLibcalls.td).
 * A program of the text prints the results. For the `llvm-ir-native` check:
 *
 *   node languages/llvm-ir/native/calls.ts > calls.ll
 */
const declared = new Set<string>();
const body: string[] = [];
let count = 0;

/** An instruction's result. */
function value(code: string): string {
  const name = `%v${count++}`;
  body.push(`${name} = ${code}`);
  return name;
}
/** A call of an intrinsic, declared once: its result. */
function call(result: string, name: string, ...values: [type: string, value: string][]): string {
  declared.add(`declare ${result} @llvm.${name}(${values.map(([type]) => type).join(", ")})`);
  return value(`call ${result} @llvm.${name}(${values.map((v) => v.join(" ")).join(", ")})`);
}
function print(type: string, result: string): void {
  const say = (format: string, ...values: string[]) =>
    body.push(`call i32 (ptr, ...) @printf(ptr @${format}, ${values.join(", ")})`);
  if (type === "i128") {
    const upper = value(`lshr i128 ${result}, 64`);
    const halves = [upper, result].map((half) => `i64 ${value(`trunc i128 ${half} to i64`)}`);
    say("two", ...halves);
  } else if (type.startsWith("i"))
    say("one", `i64 ${type === "i64" ? result : value(`sext ${type} ${result} to i64`)}`);
  else {
    const change = { fp128: "fptrunc", double: "" }[type] ?? "fpext";
    // The last digits are the library's own.
    say(
      type === "fp128" || type === "double" ? "long" : "short",
      `double ${change ? value(`${change} ${type} ${result} to double`) : result}`,
    );
  }
}
/** A call that gives two values. */
function printBoth(types: [string, string], name: string, ...values: [string, string][]): void {
  const both = `{ ${types.join(", ")} }`;
  const result = call(both, name, ...values);
  for (const [i, type] of types.entries())
    print(type, value(`extractvalue ${both} ${result}, ${i}`));
}

const UNARY =
  "sin cos tan asin acos atan sinh cosh tanh exp exp2 exp10 log log2 log10 sqrt floor ceil trunc rint nearbyint round roundeven";
const BINARY = "pow atan2 minnum maxnum minimum maximum minimumnum maximumnum";
for (const [type, name] of [
  ["float", "f32"],
  ["double", "f64"],
  ["fp128", "f128"],
] as const) {
  const [a, b, c] = ["a", "b", "c"].map(
    (from) => [type, value(`load volatile ${type}, ptr @${from}.${name}`)] as [string, string],
  ) as [[string, string], [string, string], [string, string]];
  // musl has no `roundevenl`, compiler-rt no `half` from an `fp128` or back.
  const short = type !== "fp128";
  for (const f of UNARY.split(" ").filter((f) => short || f !== "roundeven"))
    print(type, call(type, `${f}.${name}`, a));
  for (const f of BINARY.split(" ")) print(type, call(type, `${f}.${name}`, a, b));
  for (const f of ["fma", "fmuladd"]) print(type, call(type, `${f}.${name}`, a, b, c));
  for (const f of ["powi", "ldexp"])
    print(type, call(type, `${f}.${name}.i32`, b, ["i32", "%five"]));
  printBoth([type, "i32"], `frexp.${name}.i32`, b);
  for (const f of ["sincos", "modf"]) printBoth([type, type], `${f}.${name}`, b);
  for (const f of ["lround", "llround", "lrint", "llrint"])
    print("i64", call("i64", `${f}.i64.${name}`, b));
  for (const op of ["fadd", "fsub", "fmul", "fdiv", "frem"])
    print(type, value(`${op} ${b.join(" ")}, ${a[1]}`));
  print("i1", value(`fcmp olt ${a.join(" ")}, ${b[1]}`));
  for (const whole of ["i32", "i64", "i128"])
    for (const [there, back] of [
      ["fptosi", "sitofp"],
      ["fptoui", "uitofp"],
    ]) {
      const number = value(`${there} ${b.join(" ")} to ${whole}`);
      print(whole, number);
      print(type, value(`${back} ${whole} ${number} to ${type}`));
    }
  if (!short) continue;
  const half = value(`fptrunc ${b.join(" ")} to half`);
  print("half", half);
  print(type, value(`fpext half ${half} to ${type}`));
}
const [p, q] = ["p", "q"].map((from) => value(`load volatile i128, ptr @${from}`)) as [
  string,
  string,
];
for (const op of ["mul", "sdiv", "udiv", "srem", "urem"])
  print("i128", value(`${op} i128 ${p}, ${q}`));
for (const op of ["shl", "lshr", "ashr"]) print("i128", value(`${op} i128 ${p}, %far`));
for (const op of ["umul", "smul"])
  printBoth(["i128", "i1"], `${op}.with.overflow.i128`, ["i128", p], ["i128", q]);
print("i128", call("i128", "ctpop.i128", ["i128", p]));

/** The same three numbers in each type. */
const NUMBERS = [
  ["a", "0.75", "0xL00000000000000003FFE800000000000"],
  ["b", "3.25", "0xL00000000000000004000A00000000000"],
  ["c", "-1.0", "0xL0000000000000000BFFF000000000000"],
];
console.log(`; Written by languages/llvm-ir/native/calls.ts.
declare i32 @printf(ptr, ...)
${[...declared].join("\n")}
@long = constant [7 x i8] c"%.12g\\0A\\00"
@short = constant [6 x i8] c"%.5g\\0A\\00"
@one = constant [5 x i8] c"%ld\\0A\\00"
@two = constant [11 x i8] c"%016lx%lx\\0A\\00"
${NUMBERS.map(([name, short, long]) => `@${name}.f32 = global float ${short}\n@${name}.f64 = global double ${short}\n@${name}.f128 = global fp128 ${long}`).join("\n")}
@p = global i128 -170141183460469231731687303715884105
@q = global i128 1000000000000000000007
@n = global i32 5

define i32 @main() {
  %five = load volatile i32, ptr @n
  %wide = zext i32 %five to i128
  %far = mul i128 %wide, 14
  ${body.join("\n  ")}
  ret i32 0
}`);
