/**
 * Checks what a page's tests say of a RISC-V or MIPS program (../expectations.ts). Run by the `<id>-tests` check:
 *
 *   node languages/mars/tests.check.ts <package-dir> riscv|mips
 */
import { checkTests } from "../tests.check.ts";

const [, , dir, id] = process.argv;

const RISCV = [
  {
    name: "a size that is only guessed, and a point where none can be, are told",
    code: `        .data
b:      .byte 1, 2
w:      .word 5
        .text
        li a0, 3
`,
    tests: `b = 1, 2
b:1 = 1, 2
w = 5
a0 = 3.0
`,
    gives: `ok
FAIL b = 1, 2: If a number here has 1 byte, write \`b:1 = 1, 2\`, which holds: expected 1, 2, got 513, 0
ok b:1 = 1, 2
ok w = 5
FAIL a0 = 3.0: \`a0\` holds a whole number: write it without a point.`,
  },
  {
    name: "registers, memory, the output and the exit status",
    code: `        .data
data:   .half 1, 2, 3, 4
text:   .asciz "Hi"
        .align 2
wide:   .word -1
third:  .double 0.3333333333333333
        .text
        li s0, -2
        li s1, 0x41
        li t0, 7
        la t1, data
        sh t0, 2(t1)
        la t1, third
        fld fa0, 0(t1)
        fcvt.s.d fa1, fa0
        la a0, text
        li a7, 4
        ecall
        li a0, 3
        li a7, 93
        ecall
`,
    tests: `s0 = -2
x8 = 0xfffffffe
s1 = 'A'
fa0 = 0.33
fa1 = 0.333
data = 1, 7, 3, 4
text = "Hi"
wide = -1
output = "Hi"
exit = 3
`,
    gives: `ok
ok s0 = -2
ok x8 = 0xfffffffe
ok s1 = 'A'
ok fa0 = 0.33
ok fa1 = 0.333
ok data = 1, 7, 3, 4
ok text = "Hi"
ok wide = -1
ok output = "Hi"
ok exit = 3`,
  },
  {
    name: "what does not hold says what came",
    setup: `# hidden
`,
    code: `        .data
data:   .half 1, 2, 3, 4
text:   .asciz "Hi"
        .align 2
wide:   .word -1
third:  .double 0.3333333333333333
        .text
        li s0, -2
        li s1, 0x41
        li t0, 7
        la t1, data
        sh t0, 2(t1)
        la t1, third
        fld fa0, 0(t1)
        fcvt.s.d fa1, fa0
        la a0, text
        li a7, 4
        ecall
        li a0, 3
        li a7, 93
        ecall
`,
    tests: `s0 = 2   # the sign
s1 = 0x42
fa0 = 0.34
fa1 = 1
data = 1, 2, 3, 4
data = 1, 2, 3
text = "Ho"
s13 = 1
output = "Ho"
exit = 0
`,
    gives: `ok
FAIL the sign: expected 2, got -2
FAIL s1 = 0x42: expected 0x42, got 0x41
FAIL fa0 = 0.34: expected 0.34, got 0.3333333333333333
FAIL fa1 = 1: expected 1, got 0.3333333
FAIL data = 1, 2, 3, 4: expected 1, 2, 3, 4, got 1, 7, 3, 4
FAIL data = 1, 2, 3: Say how many bytes each number at \`data\` has: \`data:4 = 1, 2, 3\`.
FAIL text = "Ho": expected "Ho", got "Hi"
FAIL s13 = 1: The program has no register or label \`s13\`.
FAIL output = "Ho": expected "Ho", got "Hi"
FAIL exit = 0: expected 0, got 3`,
  },
  {
    name: "a program that does not assemble has no verdict",
    code: `        li t0, 1
        mov t1, t0
`,
    tests: `output = ""
`,
    gives: `error
at 2:9 \`mov\` is no instruction, and no macro before this line`,
  },
  {
    name: "a program that a fault ends has no verdict",
    code: `        lw t0, 0(zero)
`,
    tests: `output = ""
`,
    gives: `error
at 1:9 Nothing is at the address 0x00000000`,
  },
  {
    name: "a line of another form is a mistake of the tests",
    code: `        .data
data:   .half 1, 2, 3, 4
text:   .asciz "Hi"
        .align 2
wide:   .word -1
third:  .double 0.3333333333333333
        .text
        li s0, -2
        li s1, 0x41
        li t0, 7
        la t1, data
        sh t0, 2(t1)
        la t1, third
        fld fa0, 0(t1)
        fcvt.s.d fa1, fa0
        la a0, text
        li a7, 4
        ecall
        li a0, 3
        li a7, 93
        ecall
`,
    tests: `# a comment
output = 6
output == "6"
`,
    gives: `error
FAIL tests.txt: line 3: a test is a line such as \`a0 = 6\` or \`output = "6"\``,
  },
  {
    name: "tests without a line say so",
    code: `        .data
data:   .half 1, 2, 3, 4
text:   .asciz "Hi"
        .align 2
wide:   .word -1
third:  .double 0.3333333333333333
        .text
        li s0, -2
        li s1, 0x41
        li t0, 7
        la t1, data
        sh t0, 2(t1)
        la t1, third
        fld fa0, 0(t1)
        fcvt.s.d fa1, fa0
        la a0, text
        li a7, 4
        ecall
        li a0, 3
        li a7, 93
        ecall
`,
    tests: `# nothing
`,
    gives: `error
FAIL tests.txt: no test ran`,
  },
  {
    name: "a program that never ends has no verdict",
    code: `here:   j here
`,
    tests: `output = ""
`,
    gives: /^error\nFAIL [^\n]*: The program did not end: stopped after 20 seconds/,
  },
];

const MIPS = [
  {
    name: "a double is in two registers, which its size says",
    code: `        .data
d:      .double 0.25
        .text
        l.d $f2, d
`,
    tests: `$f2 = 0.25
$f2:8 = 0.25
`,
    gives: `ok
FAIL $f2 = 0.25: If a number here has 8 bytes, write \`$f2:8 = 0.25\`, which holds: expected 0.25, got 0
ok $f2:8 = 0.25`,
  },
  {
    name: "registers, memory, the output and the exit status",
    code: `        .data
data:   .half 1, 2, 3, 4
text:   .asciiz "Hi"
        .align 2
wide:   .word -1
third:  .double 0.3333333333333333
single: .float 0.5
        .text
        li $s0, -2
        li $s1, 0x41
        li $t0, 7
        sh $t0, data+2
        l.d $f2, third
        l.s $f4, single
        la $a0, text
        li $v0, 4
        syscall
        li $a0, 3
        li $v0, 17
        syscall
`,
    tests: `$s0 = -2
s0 = 0xfffffffe
$16 = -2
$s1 = 'A'
$f2:8 = 0.33
$f4 = 0.5
data = 1, 7, 3, 4
text = "Hi"
wide = -1
output = "Hi"
exit = 3
`,
    gives: `ok
ok $s0 = -2
ok s0 = 0xfffffffe
ok $16 = -2
ok $s1 = 'A'
ok $f2:8 = 0.33
ok $f4 = 0.5
ok data = 1, 7, 3, 4
ok text = "Hi"
ok wide = -1
ok output = "Hi"
ok exit = 3`,
  },
  {
    name: "what does not hold says what came",
    setup: `# hidden
`,
    code: `        .data
data:   .half 1, 2, 3, 4
text:   .asciiz "Hi"
        .align 2
wide:   .word -1
third:  .double 0.3333333333333333
single: .float 0.5
        .text
        li $s0, -2
        li $s1, 0x41
        li $t0, 7
        sh $t0, data+2
        l.d $f2, third
        l.s $f4, single
        la $a0, text
        li $v0, 4
        syscall
        li $a0, 3
        li $v0, 17
        syscall
`,
    tests: `$s0 = 2   # the sign
$s1 = 0x42
$f2:8 = 0.34
$f4 = 1
data = 1, 2, 3, 4
data = 1, 2, 3
text = "Ho"
$s9 = 1
output = "Ho"
exit = 0
`,
    gives: `ok
FAIL the sign: expected 2, got -2
FAIL $s1 = 0x42: expected 0x42, got 0x41
FAIL $f2:8 = 0.34: expected 0.34, got 0.3333333333333333
FAIL $f4 = 1: expected 1, got 0.5
FAIL data = 1, 2, 3, 4: expected 1, 2, 3, 4, got 1, 7, 3, 4
FAIL data = 1, 2, 3: Say how many bytes each number at \`data\` has: \`data:4 = 1, 2, 3\`.
FAIL text = "Ho": expected "Ho", got "Hi"
FAIL $s9 = 1: The program has no register or label \`$s9\`.
FAIL output = "Ho": expected "Ho", got "Hi"
FAIL exit = 0: expected 0, got 3`,
  },
  {
    name: "a program that does not assemble has no verdict",
    code: `        li $t0, 1
        mov $t1, $t0
`,
    tests: `output = ""
`,
    gives: `error
at 2:9 \`mov\` is no instruction, and no macro before this line`,
  },
  {
    name: "a program that a fault ends has no verdict",
    code: `        lw $t0, 0($zero)
`,
    tests: `output = ""
`,
    gives: `error
at 1:9 Nothing is at the address 0x00000000`,
  },
  {
    name: "a line of another form is a mistake of the tests",
    code: `        .data
data:   .half 1, 2, 3, 4
text:   .asciiz "Hi"
        .align 2
wide:   .word -1
third:  .double 0.3333333333333333
single: .float 0.5
        .text
        li $s0, -2
        li $s1, 0x41
        li $t0, 7
        sh $t0, data+2
        l.d $f2, third
        l.s $f4, single
        la $a0, text
        li $v0, 4
        syscall
        li $a0, 3
        li $v0, 17
        syscall
`,
    tests: `# a comment
output = 6
output == "6"
`,
    gives: `error
FAIL tests.txt: line 3: a test is a line such as \`a0 = 6\` or \`output = "6"\``,
  },
  {
    name: "tests without a line say so",
    code: `        .data
data:   .half 1, 2, 3, 4
text:   .asciiz "Hi"
        .align 2
wide:   .word -1
third:  .double 0.3333333333333333
single: .float 0.5
        .text
        li $s0, -2
        li $s1, 0x41
        li $t0, 7
        sh $t0, data+2
        l.d $f2, third
        l.s $f4, single
        la $a0, text
        li $v0, 4
        syscall
        li $a0, 3
        li $v0, 17
        syscall
`,
    tests: `# nothing
`,
    gives: `error
FAIL tests.txt: no test ran`,
  },
  {
    name: "a program that never ends has no verdict",
    code: `here:   j here
`,
    tests: `output = ""
`,
    gives: /^error\nFAIL [^\n]*: The program did not end: stopped after 20 seconds/,
  },
];

await checkTests(dir, ".s", id === "riscv" ? RISCV : MIPS);
