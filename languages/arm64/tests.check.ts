/**
 * Checks what a page's tests say of an ARM64 program (../expectations.ts). Run by the `arm64-tests` check:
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
ok exit = 3`,
  },
  {
    name: "what does not hold says what came",
    setup: `        mov x5, #1
`,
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
    tests: `x1 = 66   # the letter
w1 = 0x42
x1 = "A"
data = 1, 2, 3, 4
data = 1, 2, 3
text = "Ho"
wide = 0x1ffffffffffffffff
x31 = 0
lost = 1
output = "B"
output = 65
exit = 0
`,
    gives: `ok
FAIL the letter: expected 66, got 65
FAIL w1 = 0x42: expected 0x42, got 0x41
FAIL x1 = "A": \`x1\` holds one number.
FAIL data = 1, 2, 3, 4: expected 1, 2, 3, 4, got 1, 7, 3, 4
FAIL data = 1, 2, 3: Say how many bytes each number at \`data\` has: \`data:4 = 1, 2, 3\`.
FAIL text = "Ho": expected "Ho", got "Hi"
FAIL wide = 0x1ffffffffffffffff: expected 0x1ffffffffffffffff, got 0xffffffffffffffff
FAIL x31 = 0: The program has no register or label \`x31\`.
FAIL lost = 1: The program has no register or label \`lost\`.
FAIL output = "B": expected "B", got "A"
FAIL output = 65: What a program prints is a text: \`output = "6"\`.
FAIL exit = 0: expected 0, got 3`,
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
    name: "a line of another form is a mistake of the tests",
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
    tests: `# a comment
output = 6
output == "6"
`,
    gives: `error
FAIL tests.txt: line 3: a test is a line such as \`a0 = 6\` or \`output = "6"\``,
  },
  {
    name: "tests without a line say so",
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
    tests: `# nothing
`,
    gives: `error
FAIL tests.txt: no test ran`,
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
