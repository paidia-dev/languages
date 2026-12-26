/**
 * Checks what a page's tests say of an x86-64 program: the names of its registers and memory, and
 * a program that leaves nothing to judge. What a line may be and what a failure says is
 * ../expectations.test.ts's. Run by the `<id>-tests` check:
 *
 *   node languages/x86-64/tests.check.ts <package-dir> nasm|gnu
 */
import { checkTests } from "../tests.check.ts";

const [, , dir, syntax] = process.argv;

const NASM = [
  {
    name: "a size that is only guessed is told where another one holds",
    code: `        global _start
_start: mov eax, 60
        syscall
        section .data
a:      db 1, 2
        align 8
b:      dq 3
`,
    tests: `a = 1, 2
a:1 = 1, 2
`,
    gives: `ok
FAIL a = 1, 2: If a number here has 1 byte, write \`a:1 = 1, 2\`, which holds: expected 1, 2, got -1869610495, -1869574000
ok a:1 = 1, 2`,
  },
  {
    name: "registers, memory, the output and the exit status",
    code: `        default rel
        global _start
        section .text
_start: mov rax, -2
        mov ebx, 0x1241
        mov [data + 2], word 7
        movsd xmm1, [third]
        mov eax, 1
        mov edi, 1
        lea rsi, [text]
        mov edx, 2
        syscall
        mov eax, 60
        mov edi, 3
        syscall
        section .data
data:   dw 1, 2, 3, 4
text:   db "Hi", 0
wide:   dq -1
third:  dq 0.3333333333333333
`,
    tests: `rbx = 0x1241
ebx = 4673
bx = 0x1241
bl = 'A'
bh = 0x12
%edi = 3
xmm1 = 0.33
data = 1, 7, 3, 4
text = "Hi"
wide = -1
output = "Hi"
exit = 3
rzx = 1
`,
    gives: `ok
ok rbx = 0x1241
ok ebx = 4673
ok bx = 0x1241
ok bl = 'A'
ok bh = 0x12
ok %edi = 3
ok xmm1 = 0.33
ok data = 1, 7, 3, 4
ok text = "Hi"
ok wide = -1
ok output = "Hi"
ok exit = 3
FAIL rzx = 1: The program has no register or label \`rzx\`.`,
  },
  {
    name: "a program that does not assemble has no verdict",
    code: `        global _start
_start: move eax, 1
`,
    tests: `output = ""
`,
    gives: `error
at 2:9 NASM has no instruction, directive or macro \`move\``,
  },
  {
    name: "a program that a fault ends has no verdict",
    code: `        global _start
_start: mov eax, [0]
`,
    tests: `output = ""
`,
    gives: `error
at 2:1 This reads address 0x0, where the program has no memory. Should a register hold an address here?`,
  },
  {
    name: "a program that never ends has no verdict",
    code: `        global _start
_start: jmp _start
`,
    tests: `rax = 0
`,
    gives: /^error\nFAIL [^\n]*: The program did not end: stopped after 20 seconds/,
  },
];

const GNU = [
  {
    name: "a size that is only guessed is told where another one holds",
    code: `        .globl _start
_start: movl $60, %eax
        syscall
        .data
a:      .byte 1, 2
        .balign 8
b:      .quad 3
`,
    tests: `a = 1, 2
a:1 = 1, 2
`,
    gives: `ok
FAIL a = 1, 2: If a number here has 1 byte, write \`a:1 = 1, 2\`, which holds: expected 1, 2, got 513, 0
ok a:1 = 1, 2`,
  },
  {
    name: "registers, memory, the output and the exit status",
    code: `        .globl _start
_start: movq $-2, %rax
        movl $0x1241, %ebx
        movw $7, data+2(%rip)
        movsd third(%rip), %xmm1
        movl $1, %eax
        movl $1, %edi
        leaq text(%rip), %rsi
        movl $2, %edx
        syscall
        movl $60, %eax
        movl $3, %edi
        syscall
        .data
data:   .short 1, 2, 3, 4
text:   .asciz "Hi"
wide:   .quad -1
third:  .double 0.3333333333333333
`,
    tests: `rbx = 0x1241
ebx = 4673
bx = 0x1241
bl = 'A'
bh = 0x12
%edi = 3
xmm1 = 0.33
data = 1, 7, 3, 4
text = "Hi"
wide = -1
output = "Hi"
exit = 3
rzx = 1
`,
    gives: `ok
ok rbx = 0x1241
ok ebx = 4673
ok bx = 0x1241
ok bl = 'A'
ok bh = 0x12
ok %edi = 3
ok xmm1 = 0.33
ok data = 1, 7, 3, 4
ok text = "Hi"
ok wide = -1
ok output = "Hi"
ok exit = 3
FAIL rzx = 1: The program has no register or label \`rzx\`.`,
  },
  {
    name: "a program that does not assemble has no verdict",
    code: `        .globl _start
_start: move $1, %eax
`,
    tests: `output = ""
`,
    gives: `error
at 2:9 LLVM's assembler has no instruction \`move\`, and this text no macro of that name`,
  },
  {
    name: "a program that a fault ends has no verdict",
    code: `        .globl _start
_start: movl 0, %eax
`,
    tests: `output = ""
`,
    gives: `error
at 2:9 This reads address 0x0, where the program has no memory. Should a register hold an address here?`,
  },
  {
    name: "a program that never ends has no verdict",
    code: `        .globl _start
_start: jmp _start
`,
    tests: `rax = 0
`,
    gives: /^error\nFAIL [^\n]*: The program did not end: stopped after 20 seconds/,
  },
];

await checkTests(dir, syntax === "nasm" ? ".asm" : ".s", syntax === "nasm" ? NASM : GNU);
