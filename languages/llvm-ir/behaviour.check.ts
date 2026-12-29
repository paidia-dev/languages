/**
 * What the LLVM IR package does beside the examples and the conformance kit's cases: how a program
 * that fails says why, what cannot run here and says so, the outputs that show LLVM's work, and
 * the editor's answers. Run by the `llvm-ir-behaviour` check, under Node.js in the world the
 * sandbox frame gives a worker:
 *
 *   node languages/llvm-ir/behaviour.check.ts <package-dir>
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";
import type { Item } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

const TIMEOUT = { timeoutMs: 300_000 };
let failed = 0;
function expect(name: string, got: string, want: string[], not: string[] = []) {
  const missing = want.filter((text) => !got.includes(text));
  const extra = not.filter((text) => got.includes(text));
  if (missing.length + extra.length === 0) return console.log(`ok   ${name}`);
  failed++;
  console.log(
    `FAIL ${name}: no ${JSON.stringify(missing)}, or there is ${JSON.stringify(extra)}, in\n${got}`,
  );
}

/** What the items hold, each as JSON: what a stream gets in pieces is one text, as on a page. */
function datas(items: readonly Item[]): string[] {
  const all: Item["data"][] = [];
  for (const { kind, data } of items) {
    const [last, next] = [all.at(-1), data] as { stream?: string; text: string }[];
    if (kind === "text/x-ansi" && last?.stream && next && last.stream === next.stream)
      all[all.length - 1] = { stream: last.stream, text: last.text + next.text };
    else all.push(data);
  }
  return all.map((data) => JSON.stringify(data));
}

/** A `main` of these lines, whose first is the text's second. */
const main = (...lines: string[]) => `define i32 @main() {\n  ${lines.join("\n  ")}\n}\n`;
const PRINT = `@number = constant [4 x i8] c"%d\\0A\\00"\ndeclare i32 @printf(ptr, ...)\n`;
const DIVIDE = main("%zero = sub i32 1, 1", "%q = sdiv i32 7, %zero", "ret i32 %q");
/** A function that gets values after its parameter, up to where it reads the first. */
const LIST =
  "define i32 @last(i32 %n, ...) {\n  %list = alloca [24 x i8], align 8\n  call void @llvm.va_start.p0(ptr %list)\n";
const LOOP = "define i32 @main() {\n  br label %on\non:\n  br label %on\n}\n";
const OLD = main("%p = alloca i32", "%q = bitcast i32* %p to i8*", "ret i32 0");

interface Produces {
  name: string;
  output?: string;
  options?: Record<string, string>;
  text: string;
  /** The status, then texts of the items, and the lines that they link to, from 0. */
  want: string[];
  not?: string[];
  /** The line of its diagnostic, from 0. */
  line?: number;
}

const cases: Produces[] = [
  ...(["run", "interpreter"] as const).flatMap((output): Produces[] => [
    {
      name: "a main with one parameter",
      output,
      text: "define i32 @main(i32 %count) {\n  %other = sub i32 %count, 1\n  ret i32 %other\n}\n",
      want: ["ok"],
    },
    {
      name: "a main that takes the environment, which is empty",
      output,
      text: "define i64 @main(i64 %count, ptr %arguments, ptr %environment) {\n  %first = load ptr, ptr %environment\n  %none = icmp eq ptr %first, null\n  %status = select i1 %none, i64 0, i64 1\n  ret i64 %status\n}\n",
      want: ["ok"],
    },
    {
      name: "a main with other parameters",
      output,
      text: "@x = global i32 1\ndefine i32 @main(double %x) {\n  ret i32 0\n}\n",
      want: ["error", "2:12", "with no parameters, or with those that C has for it"],
    },
  ]),
  // A program that fails.
  {
    name: "a text without main",
    text: "@x = global i32 1\n",
    want: ["error", "no function `@main`"],
  },
  {
    name: "a division by zero, with its place",
    text: DIVIDE,
    want: ["error", "3:3", "a division by zero"],
    line: 2,
  },
  {
    name: "a division whose result does not fit",
    text: main("%q = sdiv i32 -2147483648, -1", "ret i32 %q"),
    want: ["error", "2:3", "does not fit"],
  },
  {
    name: "an instruction that is never to be reached",
    text: main("unreachable"),
    want: ["error", "2:3", "`unreachable` was reached"],
  },
  {
    name: "a null pointer",
    text: main("%p = inttoptr i64 0 to ptr", "%v = load i32, ptr %p", "ret i32 %v"),
    want: ["error", "3:3", "a load through a null pointer"],
  },
  {
    name: "a call of a null pointer",
    text: main("%f = inttoptr i64 0 to ptr", "%v = call i32 %f()", "ret i32 %v"),
    want: ["error", "3:3", "a call of a null pointer"],
  },
  {
    name: "a recursion without end, after what was printed",
    text: `${PRINT}define i32 @deep(i32 %n) {\n  %m = add i32 %n, 1\n  %r = call i32 @deep(i32 %m)\n  %s = add i32 %r, %n\n  ret i32 %s\n}\n${main("call i32 (ptr, ...) @printf(ptr @number, i32 42)", "%r = call i32 @deep(i32 0)", "ret i32 %r")}`,
    want: ["error", "42\\n", "the stack is full"],
  },
  {
    name: "a status other than 0",
    text: main("ret i32 3"),
    want: ["error", "The program ended with exit status 3."],
  },
  {
    name: "a function that nothing defines, where it is declared",
    text: `declare i32 @lost(i32)\n${main("%v = call i32 @lost(i32 1)", "ret i32 %v")}`,
    want: ["error", "1:13", "nothing defines `@lost`"],
  },
  {
    name: "a function of C++'s library",
    text: `declare ptr @_Znwm(i64)\n${main("%v = call ptr @_Znwm(i64 1)", "ret i32 0")}`,
    want: ["error", "nothing defines `@_Znwm`", "It is of C++'s library."],
  },
  {
    name: "a function of the C library with another type",
    text: `declare i32 @toupper(i64)\n${main("%v = call i32 @toupper(i64 97)", "ret i32 0")}`,
    want: [
      "error",
      "the C library has `@toupper` with other types",
      "(i32) -\\u003e i32",
      "where a pointer is an i64",
    ].map((w) => w.replace("\\u003e", ">")),
  },
  // What cannot run here.
  ...["run", "interpreter", "optimized", "graph", "wasm"].map(
    (output): Produces => ({
      name: "a word that is no instruction",
      output,
      text: main("%x = addd i32 1, 2", "ret i32 %x"),
      want: ["error", "2:8", "expected instruction opcode"],
      line: 1,
    }),
  ),
  {
    name: "a text with an error of the verifier",
    text: main("%x = add i32 %y, 1", "%y = add i32 1, 1", "ret i32 %x"),
    want: ["error", "2:", "Instruction does not dominate all uses", "its definition has run"],
    line: 1,
  },
  {
    name: "another processor's intrinsic",
    text: `declare i64 @llvm.x86.rdtsc()\n${main("%v = call i64 @llvm.x86.rdtsc()", "ret i32 0")}`,
    want: ["error", "3:", "instruction of another processor"],
    not: ["fatal error"],
  },
  {
    name: "another processor's type",
    text: main("%v = fpext double 1.0 to x86_fp80", "ret i32 0"),
    want: ["error", "2:3", "`x86_fp80`", "WebAssembly is none of them"],
    not: ["fatal error"],
  },
  {
    name: "another processor's assembly",
    text: main('%v = call i32 asm "mov $$5, $0", "=r"()', "ret i32 %v"),
    want: ["error", "Assembly is for the processor of the module's target"],
  },
  {
    name: "a pointer of 16 bits",
    text: `target datalayout = "e-p:16:8"\n${main("ret i32 0")}`,
    want: ["error", "1:1", "A pointer has 16 bits"],
  },
  {
    name: "the highest byte first",
    text: `target datalayout = "E-m:e-i64:64-n32:64"\n${main("ret i32 0")}`,
    want: ["ok", "highest byte of a number first"],
  },
  ...["x86_64-unknown-linux-gnu", "i386-unknown-linux-gnu"].map(
    (triple): Produces => ({
      name: `values of \`...\` read as ${triple} keeps them`,
      text: `target triple = "${triple}"\n${LIST}  %first = load i32, ptr %list\n  ret i32 %first\n}\n${main("%x = call i32 (i32, ...) @last(i32 1, i32 7)", "ret i32 0")}`,
      want: ["error", "5:3", "as the text's machine keeps them", "--target=wasm32-wasip1"],
    }),
  ),
  {
    name: "the list of values given to another function",
    text: `target triple = "x86_64-unknown-linux-gnu"\ndeclare void @other(ptr)\n${LIST}  call void @other(ptr %list)\n  ret i32 0\n}\n${main("ret i32 0")}`,
    want: ["error", "6:3", "as the text's machine keeps them"],
  },
  {
    name: "a structure that a 32-bit Linux lays out otherwise",
    text: `target triple = "i386-unknown-linux-gnu"\n%pair = type { i32, i64 }\n@p = global %pair zeroinitializer\n${main("ret i32 0")}`,
    want: ["error", "1:1", "`%pair` at other places in memory"],
  },
  ...(
    [
      ["i386-unknown-linux-gnu", "localtime", "shares structures or numbers"],
      ["x86_64-unknown-linux-gnu", "regcomp", "shares structures or numbers"],
      ["x86_64-unknown-linux-gnu", "pthread_attr_init", "shares structures or numbers"],
      ["x86_64-unknown-linux-gnu", "fesetround", "WebAssembly has neither"],
      ["arm64-apple-macosx14.0.0", "clock_gettime", "shares structures or numbers"],
      ["x86_64-w64-windows-gnu", "gmtime_r", "shares structures or numbers"],
    ] as const
  ).map(
    ([system, name, why]): Produces => ({
      name: `\`${name}\` of ${system}`,
      text: `target triple = "${system}"\ndeclare i32 @${name}(i32)\n${main(`%t = call i32 @${name}(i32 0)`, "ret i32 0")}`,
      want: ["error", "4:3", `\`@${name}\` `, why],
    }),
  ),
  {
    name: "wide characters of two bytes",
    text: `target triple = "x86_64-w64-windows-gnu"
@s = constant [2 x i16] [i16 97, i16 0]
@f = constant [4 x i8] c"%ls\\00"
declare i64 @wcslen(ptr)
declare i32 @printf(ptr, ...)
${main("%n = call i64 @wcslen(ptr @s)", "ret i32 0")}`,
    want: ["error", "7:3", "`@wcslen` shares"],
  },
  {
    name: "wide characters of two bytes on Linux, printed",
    text: `target triple = "x86_64-unknown-linux-gnu"
@s = constant [2 x i16] [i16 97, i16 0]
@f = constant [7 x i8] c"%p %ls\\00"
declare i32 @printf(ptr, ...)
${main("%n = call i32 (ptr, ...) @printf(ptr @f, ptr @s, ptr @s)", "ret i32 0")}!llvm.module.flags = !{!0}
!0 = !{i32 1, !"wchar_size", i32 2}`,
    want: ["error", "6:", "the format has `%ls`", "two bytes"],
  },
  {
    name: "wide characters in the interpreter",
    output: "interpreter",
    text: `@s = constant [2 x i32] [i32 97, i32 0]
@f = constant [4 x i8] c"%ls\\00"
declare i32 @printf(ptr, ...)
${main("%n = call i32 (ptr, ...) @printf(ptr @f, ptr @s)", "ret i32 0")}`,
    want: ["error", "5:", "does not know `%ls`"],
    not: ["undefined behaviour"],
  },
  ...(
    [
      ["i32 1", "i32"],
      ["i64 1", "double"],
    ] as const
  ).map(
    ([value, result]): Produces => ({
      name: `a function of the text called with ${value} for ${result}`,
      text: `define i32 @f(i64 %n) {\n  ret i32 0\n}\n${main(`%v = call ${result} @f(${value})`, "ret i32 0")}`,
      want: ["error", "5:", "a call with other types than the function has"],
    }),
  ),
  {
    name: "a function of the library declared without its types, and called with others",
    text: `declare ptr @malloc(...)\n${main("%p = call ptr (i32, ...) @malloc(i32 4)", "ret i32 0")}`,
    want: ["error", "the C library has `@malloc` with other types", "(i64) -> i64"],
  },
  ...(["run", "interpreter"] as const).flatMap((output) =>
    (
      [
        ["%d", "double 1.5", "a double"],
        ["%f", "i32 1", "an i32"],
        ["%s", "i32 1", "an i32"],
        ["%ld", "i32 1", "an i32"],
        ["%f", "float 1.0", "a float; C passes a double"],
        ["%d %d", "i32 1", "no value for it"],
      ] as const
    ).map(
      ([format, value, why]): Produces => ({
        name: `\`${format}\` for ${value}`,
        output,
        text: `@f = constant [${format.length + 1} x i8] c"${format}\\00"\ndeclare i32 @printf(ptr, ...)\n${main(`%n = call i32 (ptr, ...) @printf(ptr @f, ${value})`, "ret i32 0")}`,
        want: ["error", "4:", "the format has `", why],
      }),
    ),
  ),
  // What does run.
  ...(["run", "interpreter"] as const).map(
    (output): Produces => ({
      name: "what `printf` can write",
      output,
      text: `@f = constant [38 x i8] c"%.2f|%+d|%*d|%-5s|%.*s|%hhd|%lx|%c%%\\0A\\00"
@s = constant [3 x i8] c"ab\\00"
declare i32 @printf(ptr, ...)
${main("%n = call i32 (ptr, ...) @printf(ptr @f, double 3.14159, i32 5, i32 4, i32 7, ptr @s, i32 1, ptr @s, i32 300, i64 -1, i8 33)", "ret i32 0")}`,
      want: ["ok", "3.14|+5|   7|ab   |a|44|ffffffffffffffff|!%\\n"],
    }),
  ),
  {
    name: "a text for 32-bit WebAssembly, whose `long` is an i32",
    text: `target triple = "wasm32-unknown-wasip1"\n@f = constant [5 x i8] c"%ld\\0A\\00"\ndeclare i32 @printf(ptr, ...)\ndeclare i32 @strlen(ptr)\n${main("%n = call i32 @strlen(ptr @f)", "call i32 (ptr, ...) @printf(ptr @f, i32 %n)", "ret i32 0")}`,
    want: ["ok", "4\\n"],
  },
  {
    name: "LLVM's own instruction for the values of `...`",
    text: `target triple = "arm64-apple-macosx11.0.0"\n${LIST}  %first = va_arg ptr %list, i32\n  ret i32 %first\n}\n${main("%x = call i32 (i32, ...) @last(i32 1, i32 7)", "ret i32 %x")}`,
    want: ["error", "ended with exit status 7."],
  },
  {
    name: "values passed on to the library as AArch64's Linux has them",
    text: `target triple = "aarch64-unknown-linux-gnu"
%list = type { ptr, ptr, ptr, i32, i32 }
@f = constant [10 x i8] c"%d %s %g\\0A\\00"
declare i32 @vprintf(ptr, ptr)
define void @say(ptr %format, ...) {
  %values = alloca %list, align 8
  %copy = alloca %list, align 8
  call void @llvm.va_start.p0(ptr %values)
  call void @llvm.memcpy.p0.p0.i64(ptr align 8 %copy, ptr align 8 %values, i64 32, i1 false)
  %n = call i32 @vprintf(ptr %format, ptr align 8 dead_on_return %copy)
  call void @llvm.va_end.p0(ptr %values)
  ret void
}
${main("call void (ptr, ...) @say(ptr @f, i32 7, ptr @f, double 2.5)", "ret i32 0")}`,
    want: ["ok", "7 %d %s %g\\n", " 2.5\\n"],
  },
  {
    name: "the main that clang writes for WebAssembly",
    text: 'target triple = "wasm32-unknown-wasip1"\ndefine i32 @__main_argc_argv(i32 %n, ptr %all) {\n  %other = sub i32 %n, 1\n  ret i32 %other\n}\n',
    want: ["ok"],
  },
  {
    name: "the text's own functions with names of the C library",
    text: `@s = constant [6 x i8] c"hello\\00"
declare i32 @puts(ptr)
define i64 @strlen(ptr %s) {
  ret i64 1
}
define i32 @printf(ptr %s, ...) {
  ret i32 7
}
define i32 @fwrite(ptr %s) {
  ret i32 8
}
${main("%n = call i32 @puts(ptr @s)", "%v = call i32 (ptr, ...) @printf(ptr @s)", "ret i32 %v")}`,
    want: ["error", "hello\\n", "status 7"],
  },
  {
    name: "an error number that Linux has",
    text: `@s = constant [20 x i8] c"9999999999999999999\\00"\ndeclare ptr @__errno_location()\ndeclare i64 @__isoc23_strtol(ptr, ptr, i32)\n${main("%n = call i64 @__isoc23_strtol(ptr @s, ptr null, i32 10)", "%p = call ptr @__errno_location()", "%e = load i32, ptr %p", "ret i32 %e")}`,
    want: ["error", "status 34"],
  },
  {
    name: "memory freed twice",
    text: `declare ptr @malloc(i64)\ndeclare void @free(ptr)\n${main("%p = call ptr @malloc(i64 100)", "%q = call ptr @malloc(i64 100)", "call void @free(ptr %p)", "call void @free(ptr %p)", "ret i32 0")}`,
    want: ["error", "the heap is damaged"],
  },
  {
    name: "a jump out of a call",
    text: `${PRINT}@buffer = global [200 x i8] zeroinitializer, align 16
declare i32 @_setjmp(ptr) returns_twice
declare void @longjmp(ptr, i32)
define void @leave() {
  call void @longjmp(ptr @buffer, i32 5)
  unreachable
}
define i32 @main() {
  %code = call i32 @_setjmp(ptr @buffer)
  call i32 (ptr, ...) @printf(ptr @number, i32 %code)
  %first = icmp eq i32 %code, 0
  br i1 %first, label %go, label %done
go:
  call void @leave()
  br label %done
done:
  ret i32 0
}
`,
    want: ["ok", "0\\n", "5\\n"],
  },
  {
    name: "a million tail calls",
    text: `${PRINT}define i32 @count(i32 %n, i32 %sum) {
  %end = icmp eq i32 %n, 0
  br i1 %end, label %done, label %more
done:
  ret i32 %sum
more:
  %m = sub i32 %n, 1
  %s = add i32 %sum, 1
  %r = musttail call i32 @count(i32 %m, i32 %s)
  ret i32 %r
}
${main("%r = call i32 @count(i32 1000000, i32 0)", "call i32 (ptr, ...) @printf(ptr @number, i32 %r)", "ret i32 0")}`,
    want: ["ok", "1000000\\n"],
  },
  // The interpreter.
  {
    name: "its steps, with the values, a vector and what lies in memory",
    output: "steps",
    text: main(
      "%p = alloca i32",
      "store i32 7, ptr %p",
      "%v = insertelement <2 x i32> <i32 1, i32 2>, i32 7, i32 0",
      "%f = fadd double 1.5, 2.0",
      "ret i32 0",
    ),
    want: [
      "ok",
      '"to":{"name":"0x',
      '"value":"7","was":"undef"',
      '"name":"%v","value":"7 2","was":null,"count":2',
      '"name":"%f","value":"3.5"',
    ],
  },
  {
    name: "its steps up to undefined behaviour, which the last line names",
    output: "steps",
    text: `${PRINT}${main("call i32 (ptr, ...) @printf(ptr @number, i32 7)", "%p = getelementptr i32, ptr null, i32 4", "%v = load i32, ptr %p", "ret i32 0")}`,
    want: ["error", '"value":"0x10"', "undefined behaviour"],
    not: ['"stream":"stdout"'],
  },
  {
    name: "a branch on poison",
    output: "interpreter",
    text: main(
      "%v = add nsw i32 2147483647, 1",
      "%c = icmp eq i32 %v, 0",
      "br i1 %c, label %a, label %b",
    ).replace(/\}\n$/, "a:\n  ret i32 0\nb:\n  ret i32 1\n}\n"),
    want: ["error", "4:", "undefined behaviour", "poison", "from line 3"],
  },
  {
    name: "a null pointer in a function of the library",
    output: "interpreter",
    text: `declare i64 @strlen(ptr)\n${main("%v = call i64 @strlen(ptr null)", "ret i32 0")}`,
    want: ["error", "3:", "undefined behaviour"],
  },
  {
    name: "a function it does not have",
    output: "interpreter",
    text: `declare double @sin(double)\n${main("%v = call double @sin(double 1.0)", "ret i32 0")}`,
    want: ["error", "3:", "does not know `@sin`", "strlen"],
  },
  {
    name: "more memory than it may take",
    output: "interpreter",
    text: `declare ptr @malloc(i64)\n${main("%p = call ptr @malloc(i64 80000000)", "%none = icmp eq ptr %p, null", "%status = select i1 %none, i32 0, i32 1", "ret i32 %status")}`,
    want: ["ok"],
  },
  {
    name: "a loop without end",
    output: "interpreter",
    text: LOOP,
    want: ["error", "4:3", "stopped after 1,000,000 steps"],
    line: 3,
  },
  {
    name: "a text without main",
    output: "interpreter",
    text: "@x = global i32 1\n",
    want: ["error", "no function `@main`"],
  },
  {
    name: "more output than it keeps",
    output: "interpreter",
    text: `@many = constant [60001 x i8] c"${"x".repeat(60_000)}\\00"\ndeclare i32 @puts(ptr)\n${LOOP.replace("on:\n", "on:\n  call i32 @puts(ptr @many)\n")}`,
    want: ["error", "stopped after a megabyte of output"],
  },
  {
    name: "each step, its line and its result",
    output: "interpreter",
    text: main("%a = add i32 40, 2", "%b = mul i32 %a, 2", "ret i32 0"),
    want: [
      "ok",
      '"Step","Line","Function","Instruction","Result"',
      '[1,2,"@main","%a = add i32 40, 2","i32 42"]',
      "i32 84",
    ],
  },
  // LLVM's passes.
  {
    name: "a pass by its name",
    output: "passes",
    options: { pass: "mem2reg" },
    text: main("%p = alloca i32", "store i32 5, ptr %p", "%v = load i32, ptr %p", "ret i32 %v"),
    want: ["ok", "; opt -S -passes='mem2reg'", "ret i32 5", '"mappings":[{'],
    not: ["alloca", "!dbg"],
  },
  {
    name: "passes one after the other",
    output: "passes",
    options: { pass: "mem2reg", second: "licm", third: "simplifycfg" },
    text: main("ret i32 5"),
    want: ["ok", "-passes='mem2reg,", "simplifycfg'"],
  },
  {
    name: "the text's own RUN line, and what an analysis prints",
    output: "passes",
    text: `; RUN: opt -passes='print<domtree>' -S %s\n${main("ret i32 5")}`,
    want: [
      "ok",
      "print\\u003cdomtree\\u003e".replaceAll("\\u003c", "<").replaceAll("\\u003e", ">"),
      "Dominator Tree",
    ],
  },
  {
    name: "a RUN line with a pass that does not exist",
    output: "passes",
    text: `; RUN: opt -passes=mem2rge -S %s\n${main("ret i32 5")}`,
    want: ["error", "unknown pass name 'mem2rge'"],
  },
  {
    name: "what is left out of a RUN line",
    output: "passes",
    text: `; RUN: opt -force-vector-width=4 \\\n; RUN:   -p instcombine -S %s\n${main("ret i32 5")}`,
    want: ["ok", "-passes='instcombine'", "; left out of the RUN line", "-force-vector-width=4"],
  },
  {
    name: "a function the passes leave alone",
    output: "passes",
    options: { pass: "mem2reg" },
    text: "define void @f() noinline optnone {\n  %p = alloca i32\n  ret void\n}\n",
    want: ["ok", "@f has the attribute `optnone`", "alloca"],
  },
  {
    name: "LLVM's own choice of passes, without what it knows of the target",
    output: "optimized",
    options: { optimize: "o2" },
    text: `target triple = "x86_64-unknown-linux-gnu"\n${main("%a = add i32 1, 2", "ret i32 %a")}`,
    want: ["ok", "; opt -S -O2", "; without what LLVM knows of x86_64", "ret i32 3"],
    not: ["unable to", "failed to infer"],
  },
  {
    name: "for size: LLVM's attribute, which has no level for it",
    output: "optimized",
    options: { optimize: "os" },
    text: main("%a = add i32 1, 2", "ret i32 %a"),
    want: [
      "ok",
      "; opt -S -O2",
      "; each function with the attribute `optsize`",
      "optsize",
      "ret i32 3",
    ],
  },
  {
    name: "a text with debug information of its own, which stays, and gives no lines of the text",
    output: "passes",
    text: `define i32 @main() !dbg !3 {
  %a = add i32 1, 2, !dbg !6
  ret i32 %a, !dbg !6
}
!llvm.dbg.cu = !{!0}
!llvm.module.flags = !{!2}
!0 = distinct !DICompileUnit(language: DW_LANG_C, file: !1, emissionKind: FullDebug)
!1 = !DIFile(filename: "a.c", directory: "/")
!2 = !{i32 2, !"Debug Info Version", i32 3}
!3 = distinct !DISubprogram(name: "main", file: !1, line: 1, type: !4, unit: !0, spFlags: DISPFlagDefinition)
!4 = !DISubroutineType(types: !5)
!5 = !{null}
!6 = !DILocation(line: 1, scope: !3)
`,
    want: ["ok", "!dbg !", "DILocation(line: 1", '"mappings":[]'],
  },
  // The other outputs.
  {
    name: "the control flow, with the values of a switch",
    output: "graph",
    text: "define i32 @f(i32 %n) {\nstart:\n  switch i32 %n, label %other [ i32 7, label %seven ]\nseven:\n  ret i32 1\nother:\n  ret i32 0\n}\n",
    want: ["ok", '"from":"%start","to":"%seven","label":"7"', '"label":"default"'],
  },
  {
    name: "the WebAssembly, with the lines it is from",
    output: "wasm",
    options: { optimize: "o1" },
    text: "define i32 @add(i32 %a, i32 %b) {\n  %s = add i32 %a, %b\n  ret i32 %s\n}\n",
    want: ["ok", "i32.add", '"mappings":[{'],
  },
];

const run = await startPackage(dir, { roles: ["outputs"], variant: 0 });
for (const { name, output = "run", options, text, want, not, line } of cases) {
  const uri = run.open(text, { uri: "playground:///check/behaviour" });
  const trigger = output === "run" || output === "interpreter" ? "run" : "demand";
  const { status, items } = await run.produce(
    { output, textDocument: { uri }, trigger, ...(options ? { options } : {}) },
    TIMEOUT,
  );
  run.notify("textDocument/didClose", { textDocument: { uri } });
  const links = items.flatMap(({ source }) => (source ? [`from line ${source.start.line}`] : []));
  const got = [status, ...datas(items), ...links].join("\n");
  // Colours, and the code's own quotes.
  expect(`${output}: ${name}`, got.replaceAll(/\\u001b\[\d*m/g, ""), want, not);
  if (line === undefined) continue;
  const marked = items
    .filter(({ kind }) => kind === "application/vnd.playground.diagnostics+json")
    .flatMap(({ data }) => data as { severity: number; range: { start: { line: number } } }[]);
  expect(
    `${output}: ${name}, marked in the text`,
    marked.map(({ severity, range }) => `${severity} ${range.start.line}`).join(),
    [`1 ${line}`],
  );
}

// Every pass the reader can choose, on a function with a loop and on its own result.
const [first] = run.manifest.outputs.find(({ id }) => id === "passes")?.options ?? [];
const sum = readFileSync(join(dir, "examples/variables.ll"), "utf8").replace(/^; RUN.*\n/, "");
for (const { id } of (first?.values ?? []).filter(({ id }) => id !== "run-line")) {
  const uri = run.open(sum, { uri: "playground:///check/pass" });
  const { status, items } = await run.produce(
    {
      output: "passes",
      textDocument: { uri },
      trigger: "demand",
      options: { pass: "mem2reg", second: id, third: id },
    },
    TIMEOUT,
  );
  const kinds = items.map(({ kind }) => kind).join();
  expect(`passes: ${id} twice after mem2reg`, `${status} ${kinds} ${JSON.stringify(items)}`, [
    "ok application/vnd.playground.code+json ",
    "define i32 @sum",
  ]);
}

/** An output's texts of a document, after `hidden` lines that the reader does not see. */
const texts = async (output: string, uri: string, code: string, hidden: number, more = {}) => {
  const text = `${"; the page's own\n".repeat(hidden)}${code}`;
  run.open(text, { uri });
  const { items } = await run.produce(
    { output, textDocument: { uri, text, firstLine: hidden }, trigger: "run", ...more },
    TIMEOUT,
  );
  run.notify("textDocument/didClose", { textDocument: { uri } });
  // Ranges are the document's.
  return datas(items.filter(({ kind }) => !kind.includes("diagnostics"))).join("");
};
const WRONG = `${PRINT}${DIVIDE.replace("%q\n", "%q ; the end\n")}`;
for (const output of ["run", "interpreter", "wasm", "optimized", "passes"]) {
  const [without, after] = [
    await texts(output, "playground:///check/shown", WRONG, 0),
    await texts(output, "playground:///check/hidden", WRONG, 3),
  ];
  // Ranges are the document's; the numbers in the texts are the reader's.
  const ranges = /"mappings":.*$/;
  expect(
    `${output}: the texts count the reader's lines, not the hidden ones`,
    after.replace(ranges, ""),
    [without.replace(ranges, "")],
  );
}

// Two playgrounds of a page have one worker.
const ECHO = (name: string) => `@name = constant [2 x i8] c"${name}\\00"
declare i32 @puts(ptr)
declare i32 @putchar(i32)
declare i32 @getchar()
define i32 @main(i32 %count, ptr %all) {
  br label %again
again:
  %i = phi i32 [ 0, %0 ], [ %j, %again ]
  call i32 @puts(ptr @name)
  %c = call i32 @getchar()
  call i32 @putchar(i32 %c)
  %j = add i32 %i, 1
  %more = icmp slt i32 %j, 300
  br i1 %more, label %again, label %end
end:
  %at = getelementptr ptr, ptr %all, i32 1
  %one = load ptr, ptr %at
  call i32 @puts(ptr %one)
  ret i32 0
}
`;
const together = await Promise.all(
  ["a", "b"].flatMap((name) =>
    ["run", "interpreter"].map((output) =>
      texts(output, `playground:///${name}-${output}/main`, ECHO(name), 0, {
        stdin: name.toUpperCase().repeat(300),
        argv: [`for ${name}`],
      }),
    ),
  ),
);
expect(
  "two playgrounds run at once, each with its own input and output",
  together
    .map((said) => [...new Set(said.match(/for [ab]|\b[ab](?=\\n)|[AB](?=[ab]\b)/g))].sort().join())
    .join(" "),
  ["A,a,for a A,a,for a B,b,for b B,b,for b"],
);

// A program that computes for ever: the host's time limit ends it.
const shown: Item[] = [];
const endless = run.open(
  `${PRINT}define i32 @main() {
  call i32 (ptr, ...) @printf(ptr @number, i32 1)
  call i32 (ptr, ...) @printf(ptr @number, i32 2)
  br label %on
on:
  br label %on
}
`,
  { uri: "playground:///check/endless" },
);
const ended = await run
  .produce(
    { output: "run", textDocument: { uri: endless }, trigger: "run" },
    { timeoutMs: 20_000, onItems: (items) => shown.push(...items) },
  )
  .then(
    ({ status }) => status,
    (error: { code?: string }) => error.code ?? String(error),
  );
expect(
  "what a program printed before it computed for ever is shown",
  [ended, ...datas(shown)].join("|"),
  ['timeout|{"stream":"stdout","text":"1\\n2\\n"}'],
);
await run.close();

// The editor.
const lsp = await startPackage(dir, { roles: ["lsp"], variant: 0 });
const at = (line: number, character: number) => ({ line, character });
let uri = "";
const open = async (text: string) => {
  uri = lsp.open(text, { uri: "playground:///check/editor" });
  const found = await lsp.diagnostics(uri, TIMEOUT);
  return found
    .map(({ range: { start, end }, severity, message }) => {
      const [first, ...more] = [`${start.line}:${start.character}`, `${end.line}:${end.character}`];
      return `${first}-${more} ${severity} ${message}`;
    })
    .join("\n");
};
const ask = async (method: string, params: object) =>
  JSON.stringify(
    await lsp.request(`textDocument/${method}`, { textDocument: { uri }, ...params }, TIMEOUT),
  );

expect("editor: a text without a fault", await open(main("ret i32 0")), [""], ["1"]);
expect(
  "editor: two functions with an error each",
  await open(
    "define i32 @f() {\n  ret i64 0\n}\ndefine void @g() {\n  %x = add i32 1\n  ret void\n}\n",
  ),
  ["1:6-1:9 1", "5:2-5:5 1"],
);
expect(
  "editor: more errors than are looked for",
  await open(
    Array.from(
      { length: 21 },
      (_, i) => `define void @f${i}() {\n  %x = add i32 1\n  ret void\n}\n`,
    ).join(""),
  ),
  ["78:2-78:5 2 There are more errors than these 20"],
  ["82:"],
);
expect("editor: LLVM's lint", await open(DIVIDE.replace("%zero\n", "0\n")), [
  "2:2",
  "Division by zero",
]);
expect(
  "editor: the length of a string, with its fix",
  `${await open('@s = constant [3 x i8] c"hello\\00"\n')}${await ask("codeAction", { range: { start: at(0, 16), end: at(0, 16) }, context: { diagnostics: [] } })}`,
  ["The text has 6 bytes", '"newText":"[6 x i8]"'],
);
expect("editor: the old way to write a pointer type", await open(OLD), [
  "`i32*` is the old way to write a pointer type. Write `ptr`.",
  "`i8*` is the old way",
]);
expect(
  "editor: an old `load`",
  await open("define i32 @f(ptr %p) {\n  %v = load i32* %p\n  ret i32 %v\n}\n"),
  ["Write `i32, ptr`."],
);
await open(OLD);
expect(
  "editor: every old pointer type at once",
  await ask("codeAction", {
    range: { start: at(2, 16), end: at(2, 16) },
    context: { diagnostics: [] },
  }),
  ["Write `ptr`", "Write every pointer type as `ptr`"],
);
const PLACE = { range: { start: at(0, 16), end: at(0, 16) }, context: { diagnostics: [] } };
await open('@s = constant [3 x i8] c"hello\\00"\n@p = global i8* null\n@q = global i8* null\n');
const own = await ask("codeAction", PLACE);
expect(
  "editor: a string's length is not a pointer type",
  own.includes("every pointer type") ? own : "its own fix alone",
  ["its own fix alone"],
);
await open(
  "define i32 @twice(i32 %n) {\nstart:\n  %sum = add nsw i32 %n, %n\n  br label %end\nend:\n  ret i32 %sum\n}\n",
);
const hovers: [string, number, number, string[]][] = [
  ["an instruction", 2, 10, ["```llvm-ir", "add nuw nsw", "sum of its two operands"]],
  ["a flag of one", 2, 14, ["poison"]],
  ["a type", 2, 18, ["32 bits"]],
  ["a value, with its type", 5, 12, ["%sum = add nsw i32 %n, %n", "Of type `i32`"]],
  ["a parameter", 2, 22, ["i32 %n", "A parameter."]],
  ["a block", 3, 13, ["A basic block."]],
];
for (const [name, line, character, want] of hovers)
  expect(`editor: hover on ${name}`, await ask("hover", { position: at(line, character) }), want);
expect("editor: from a value to its definition", await ask("definition", { position: at(5, 12) }), [
  '"start":{"line":2,"character":2}',
]);
expect(
  "editor: the uses of a parameter",
  await ask("references", { position: at(0, 23), context: { includeDeclaration: true } }),
  [
    '"start":{"line":0,"character":22}',
    '"start":{"line":2,"character":21}',
    '"start":{"line":2,"character":25}',
  ],
);
const completed: [string, string, string[], string[]][] = [
  ["instructions", "  ", ['"label":"getelementptr"', '"label":"phi"'], []],
  [
    "the values and parameters so far",
    "  %y = add i32 %",
    ['"label":"%n"', '"label":"%x"'],
    ['"label":"%next"'],
  ],
  ["blocks after label", "  br label %", ['"label":"%next"'], ['"label":"%x"']],
  ["what icmp compares by", "  %y = icmp ", ['"label":"slt"'], ['"label":"phi"']],
  ["functions and globals", "  call i32 @", ['"label":"@f"', '"label":"@g"'], ['"label":"%n"']],
];
for (const [name, line, want, not] of completed) {
  await open(
    `@g = global i32 1\ndefine i32 @f(i32 %n) {\n  %x = add i32 %n, 1\n${line}\nnext:\n  ret i32 %x\n}\n`,
  );
  expect(
    `editor: completion of ${name}`,
    await ask("completion", { position: at(3, line.length) }),
    want,
    not,
  );
}
await lsp.close();

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
