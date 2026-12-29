/**
 * Checks that a print longer than one message arrives whole (the framework's `MAX_MESSAGE_LENGTH`, 16 Mi
 * characters), in each language that runs programs: the worker library cuts the text into pieces, so
 * the host gets all of it, in several items (the framework's D163, docs/plan.md L31). Run by
 * `checks.long-print`:
 *
 *   node languages/long-print.check.ts <package-dir>…
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Manifest } from "@paidia/protocol";
import { startPackage } from "@paidia/core/conformance";

/** How many `x` each program prints, 17 Mi: more than one message holds. */
const LONG = 17 * 1024 * 1024;
/** What twenty doublings make `LONG` of, where a text cannot be as long as the print. */
const SEED = "x".repeat(LONG / 2 ** 20);
const ZIG_STD = 'const std = @import("std");\n';

/** Each language's program, by the package's id. */
const PROGRAMS: Record<string, string> = {
  arm64: `        ldr x1, count
        mov x0, #'x'
next:
${"        msr console, x0\n".repeat(64)}        subs x1, x1, #1
        b.ne next
        hlt #0
        .data
count:  .quad ${LONG / 64}
`,
  bqn: `•Out ${LONG}⥊"x"\n`,
  c: `#include <stdio.h>\nint main(void) {\n  for (int i = 0; i < ${LONG}; i++) putchar('x');\n}\n`,
  clingo: `#script (lua)\nfunction long() return string.rep("x", ${LONG}) end\n#end.\np(@long()).\n`,
  clojurescript: `(print (.repeat "x" ${LONG}))\n`,
  "common-lisp": `(write-string (make-string ${LONG} :initial-element #\\x))\n`,
  cpp: `#include <iostream>\n#include <string>\nint main() { std::cout << std::string(${LONG}, 'x'); }\n`,
  csharp: `Console.Write(new string('x', ${LONG}));\n`,
  dart: `void main() => print('x' * ${LONG});\n`,
  effekt: `def main() = println("x".repeat(${LONG}))\n`,
  egglog: `(let $s0 "${SEED}")\n${Array.from({ length: 20 }, (_, i) => `(let $s${i + 1} (+ $s${i} $s${i}))\n`).join("")}(extract $s20)\n`,
  elixir: `IO.write(String.duplicate("x", ${LONG}))\n`,
  elpi: `pred twice i:int, i:string, o:string.
twice 0 S S :- !.
twice N S R :- M is N - 1, T is S ^ S, twice M T R.
main :- twice 20 "${SEED}" S, print S.
`,
  erlang: `main(_) -> io:put_chars(binary:copy(<<"x">>, ${LONG})).\n`,
  forth: `: LONG ${LONG / 64} 0 DO ." ${"x".repeat(64)}" LOOP ;\nLONG\n`,
  fortran: `program p\n  print '(a)', repeat("x", ${LONG})\nend program p\n`,
  fsharp: `printf "%s" (String.replicate ${LONG} "x")\n`,
  gleam: `import gleam/io\nimport gleam/string\n\npub fn main() {\n  io.println(string.repeat("x", ${LONG}))\n}\n`,
  go: `package main\n\nimport (\n\t"fmt"\n\t"strings"\n)\n\nfunc main() { fmt.Print(strings.Repeat("x", ${LONG})) }\n`,
  haskell: `import qualified Data.ByteString.Char8 as B\n\nmain :: IO ()\nmain = B.putStr (B.replicate ${LONG} 'x')\n`,
  idris2: `module Main

double : Nat -> String -> String
double Z s = s
double (S k) s = double k (s ++ s)

main : IO ()
main = putStrLn (double 20 "${SEED}")
`,
  java: `void main() {\n    IO.println("x".repeat(${LONG}));\n}\n`,
  javascript: `console.log("x".repeat(${LONG}));\n`,
  jq: `"x" * ${LONG}\n`,
  koka: `fun main()\n  println("x".repeat(${LONG}))\n`,
  "llvm-ir": `declare i32 @putchar(i32)
define i32 @main() {
  br label %loop
loop:
  %i = phi i32 [ 0, %0 ], [ %next, %loop ]
  call i32 @putchar(i32 120)
  %next = add i32 %i, 1
  %more = icmp slt i32 %next, ${LONG}
  br i1 %more, label %loop, label %done
done:
  ret i32 0
}
`,
  logo: `make "x "${"x".repeat(64)}\nrepeat 14 [make "x word :x :x]\nrepeat ${LONG / 2 ** 20} [type :x]\n`,
  lua: `io.write(string.rep("x", ${LONG}))\n`,
  minizinc: `function string: long(int: n) =
  if n = 0 then "x" else let { string: half = long(n - 1) } in half ++ half endif;
output [long(24), long(20)];
`,
  mips: `        .data
x:      .space 4096
        .text
        la $t0, x
        li $t1, 0x78787878
        li $t2, 1024
fill:   sw $t1, ($t0)
        addiu $t0, $t0, 4
        addiu $t2, $t2, -1
        bnez $t2, fill
        li $s0, ${LONG / 4096}
again:  li $a0, 1
        la $a1, x
        li $a2, 4096
        li $v0, 15
        syscall
        addiu $s0, $s0, -1
        bnez $s0, again
        li $v0, 10
        syscall
`,
  nix: `let twice = s: s + s; go = n: if n == 0 then "x" else twice (go (n - 1)); in\ngo 24 + go 20\n`,
  ocaml: `let () = print_string (String.make ${LONG} 'x')\n`,
  oxcaml: `let () = print_string (String.make ${LONG} 'x')\n`,
  php: `<?php echo str_repeat("x", ${LONG}), "\\n";\n`,
  // SWI-Prolog refuses a repeat count this large: 1024 writes.
  prolog: `?- forall(between(1, 1024, _), format("~*c", [${LONG / 1024}, 0'x])).\n`,
  python: `print("x" * ${LONG})\n`,
  qsharp: `operation Main() : Unit {
    mutable text = "${SEED}";
    for _ in 1..20 { set text = text + text; }
    Message(text);
}
`,
  r: `cat(strrep("x", ${LONG}), "\\n")\n`,
  riscv: `        .data
x:      .space 4096
        .text
        la t0, x
        li t1, 0x78787878
        li t2, 1024
fill:   sw t1, (t0)
        addi t0, t0, 4
        addi t2, t2, -1
        bnez t2, fill
        li s0, ${LONG / 4096}
again:  li a0, 1
        la a1, x
        li a2, 4096
        li a7, 64
        ecall
        addi s0, s0, -1
        bnez s0, again
        li a7, 10
        ecall
`,
  ruby: `print "x" * ${LONG}\n`,
  scala: `@main def long(): Unit =\n  println("x" * ${LONG})\n`,
  scheme: `(import (scheme base) (scheme write))\n(display (make-string ${LONG} #\\x))\n`,
  shell: `x=${SEED}; for ((i = 0; i < 20; i++)); do x=$x$x; done; echo "$x"\n`,
  // 16 Mi and 1 Mi: SOSML interprets, and a doubling is fast there.
  sml: `fun double (s, 0) = s
  | double (s, n) = double (s ^ s, n - 1)
val () = let val mi = double ("x", 20) in print (double (mi, 4) ^ mi) end
`,
  smtlib: `(define-fun s0 () String "x")
${Array.from({ length: 24 }, (_, i) => `(define-fun s${i + 1} () String (str.++ s${i} s${i}))\n`).join("")}(simplify (str.++ s24 s20))
`,
  typescript: `console.log("x".repeat(${LONG}));\n`,
  uiua: `&p ↯${LONG}@x\n`,
  // A mebibyte of `x`, printed until `LONG` are out.
  wat: `(module
  (import "console" "write" (func $write (param i32 i32)))
  (memory (export "memory") 16)
  (func (export "main") (local $left i32)
    (memory.fill (i32.const 0) (i32.const 0x78) (i32.const 0x100000))
    (local.set $left (i32.const ${LONG / 2 ** 20}))
    (loop $again
      (call $write (i32.const 0) (i32.const 0x100000))
      (br_if $again (local.tee $left (i32.sub (local.get $left) (i32.const 1)))))))
`,
  "x86-64": `        global _start
_start: mov edi, block
        mov ecx, 65536
        mov al, 'x'
        rep stosb
        mov ebx, ${LONG / 65536}
.next:  mov eax, 1
        mov edi, 1
        mov esi, block
        mov edx, 65536
        syscall
        dec ebx
        jnz .next
        mov eax, 60
        xor edi, edi
        syscall
        section .bss
block:  resb 65536
`,
  zig: `${ZIG_STD}pub fn main(init: std.process.Init) !void {
    const all = try init.gpa.alloc(u8, ${LONG});
    defer init.gpa.free(all);
    @memset(all, 'x');
    try std.Io.File.stdout().writeStreamingAll(init.io, all);
}
`,
};

/** The engines of a package's runs that print in ways of their own, where they are more than one. */
const VARIANTS: Record<string, number[]> = { erlang: [0, 1], ocaml: [0, 1], oxcaml: [0, 1] };

/** The longest run of `x` across the texts, in their order. */
function longestRun(texts: string[]): number {
  let longest = 0;
  let length = 0;
  for (const text of texts)
    for (let i = 0; i < text.length; i++) {
      length = text.charCodeAt(i) === 0x78 ? length + 1 : 0;
      if (length > longest) longest = length;
    }
  return longest;
}

let failed = false;
for (const dir of process.argv.slice(2)) {
  const { id } = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Manifest;
  const program = PROGRAMS[id];
  if (program === undefined) throw new Error(`${id}: no program that prints much`);
  for (const variant of VARIANTS[id] ?? [undefined]) {
    const began = performance.now();
    const pkg = await startPackage(dir, {
      roles: ["outputs"],
      ...(variant === undefined ? {} : { variant }),
    });
    const { status, items } = await pkg.produce(
      { output: "run", textDocument: { uri: pkg.open(program) }, trigger: "run" },
      { timeoutMs: 120_000 },
    );
    const texts = items.map(({ data }) => {
      if (typeof data === "string") return data;
      const text = (data as { text?: unknown } | null)?.text;
      return typeof text === "string" ? text : "";
    });
    const printed = longestRun(texts);
    const pieces = texts.filter((text) => text.includes("x".repeat(64))).length;
    const right = status === "ok" && printed === LONG && pieces > 1;
    failed ||= !right;
    const name = variant === undefined ? id : `${id}, variant ${variant}`;
    const seconds = ((performance.now() - began) / 1000).toFixed(1);
    console.log(
      right
        ? `ok   ${name} (${seconds} s)`
        : `FAIL ${name}: ${status}, ${printed} of ${LONG} in ${pieces} items: ${JSON.stringify(items).slice(-2000)}`,
    );
    await pkg.close();
  }
}
process.exit(failed ? 1 : 0);
