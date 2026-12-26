/**
 * Checks what a page's tests say of an ARM64 program: the names of its registers and memory, and
 * a program that leaves nothing to judge. What a line may be and what a failure says is
 * ../expectations.test.ts's. Run by the `arm64-tests` check:
 *
 *   node languages/arm64/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

await checkTests(process.argv[2], ".s", [
  {
    name: "registers, memory, the output and the exit status",
    code: `        mov x0, #-2
        mov w1, #0x41
        adr x2, data
        mov w3, #7
        strh w3, [x2, #2]
        msr console, x1
        mov x0, #3
        mov x8, #93
        svc #0
        .data
data:   .hword 1, 2, 3, 4
text:   .asciz "Hi"
wide:   .quad -1
`,
    tests: `x1 = 'A'
w1 = 0x41
X0 = 3
data = 1, 7, 3, 4
data:4 = 0x70001
text = "Hi"
wide = -1
wide = 0xffffffffffffffff
output = "A"
exit = 3
x31 = 0
`,
    gives: `ok
ok x1 = 'A'
ok w1 = 0x41
ok X0 = 3
ok data = 1, 7, 3, 4
ok data:4 = 0x70001
ok text = "Hi"
ok wide = -1
ok wide = 0xffffffffffffffff
ok output = "A"
ok exit = 3
FAIL x31 = 0: The program has no register or label \`x31\`.`,
  },
  {
    name: "a program that does not assemble has no verdict",
    code: `        mov x0, #1
        moov x1, x0
`,
    tests: `output = ""
`,
    gives: `error
at 2:9 \`moov\` is no instruction of A64, and no macro of this text. Did you mean \`mov\`, \`movk\`, \`movn\`?`,
  },
  {
    name: "a program that a fault ends has no verdict",
    code: `        mov x0, #0
        sub x0, x0, #8
        ldr x1, [x0]
        hlt #0
`,
    tests: `output = ""
`,
    gives: `error
at 3:9 a negative address is outside the program's memory, which ends at 0xf`,
  },
  {
    name: "a program that never ends has no verdict",
    code: `here:   nop
        b here
`,
    tests: `x0 = 0
`,
    gives: /^error\nFAIL [^\n]*: The program did not end: stopped after 20 seconds/,
  },
]);
