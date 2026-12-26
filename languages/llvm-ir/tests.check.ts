/**
 * Checks what a page's tests say of an LLVM IR program (../expectations.ts). Run by the `llvm-ir-tests` check:
 *
 *   node languages/llvm-ir/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

await checkTests(process.argv[2], ".ll", [
  {
    name: "variables, the output and the exit status",
    code: `@data = global [4 x i16] [i16 1, i16 2, i16 3, i16 4]
@text = constant [3 x i8] c"Hi\\00"
@wide = global i64 -1
@third = global double 0.0
@own = internal global i32 5
@stdout = external global ptr
declare i32 @printf(ptr, ...)
define i32 @main() {
  %second = getelementptr i16, ptr @data, i32 1
  store i16 7, ptr %second
  %n = load i32, ptr @own
  store i32 %n, ptr @own
  %third = fdiv double 1.0, 3.0
  store double %third, ptr @third
  call i32 (ptr, ...) @printf(ptr @text)
  ret i32 3
}
`,
    tests: `@data = 1, 7, 3, 4
data:4 = 0x70001, 0x40003
@text = "Hi"
@wide = -1
@third = 0.33
output = "Hi"
exit = 3
`,
    gives: `ok
ok @data = 1, 7, 3, 4
ok data:4 = 0x70001, 0x40003
ok @text = "Hi"
ok @wide = -1
ok @third = 0.33
ok output = "Hi"
ok exit = 3`,
  },
  {
    name: "what does not hold says what came",
    setup: `; hidden
`,
    code: `@data = global [4 x i16] [i16 1, i16 2, i16 3, i16 4]
@text = constant [3 x i8] c"Hi\\00"
@wide = global i64 -1
@third = global double 0.0
@own = internal global i32 5
declare i32 @printf(ptr, ...)
define i32 @main() {
  %second = getelementptr i16, ptr @data, i32 1
  store i16 7, ptr %second
  %n = load i32, ptr @own
  store i32 %n, ptr @own
  %third = fdiv double 1.0, 3.0
  store double %third, ptr @third
  call i32 (ptr, ...) @printf(ptr @text)
  ret i32 3
}
`,
    tests: `@data = 1, 2, 3, 4   # the table
@data = 1, 2, 3
@text = "Ho"
@wide = 1
@third = 0.34
@own = 5
@lost = 1
output = "Ho"
exit = 0
`,
    gives: `ok
FAIL the table: expected 1, 2, 3, 4, got 1, 7, 3, 4
FAIL @data = 1, 2, 3: Say how many bytes each number at \`@data\` has: \`@data:4 = 1, 2, 3\`.
FAIL @text = "Ho": expected "Ho", got "Hi"
FAIL @wide = 1: expected 1, got -1
FAIL @third = 0.34: expected 0.34, got 0.3333333333333333
ok @own = 5
FAIL @lost = 1: The program has no variable \`@lost\`.
FAIL output = "Ho": expected "Ho", got "Hi"
FAIL exit = 0: expected 0, got 3`,
  },
  {
    name: "a program that LLVM refuses has no verdict",
    code: `define i32 @main() {
  ret i64 0
}
`,
    tests: `output = ""
`,
    gives: `error
at 2:7 value doesn't match function result type 'i32'`,
  },
  {
    name: "a program that a fault ends has no verdict",
    code: `define i32 @main() {
  call void @llvm.trap()
  ret i32 0
}
declare void @llvm.trap()
`,
    tests: `output = ""
`,
    gives: `error
FAIL output = "": Aborted`,
  },
  {
    name: "nor has one that divides by zero, whatever held before",
    code: `@g = global i32 3
define i32 @main() {
  store i32 4, ptr @g
  %n = load i32, ptr @g
  %zero = sub i32 %n, 4
  %x = sdiv i32 1, %zero
  ret i32 %x
}
`,
    tests: `@g = 4
exit = 0
`,
    gives: `error
at 6:3 a division by zero`,
  },
  {
    name: "a program that never began says why, and its warning stands beside that",
    code: `define i32 @main() {
  %x = call i32 asm "nonsense", "=r"()
  store i32 1, ptr null
  ret i32 %x
}
`,
    tests: `exit = 0
`,
    gives:
      /^error\nFAIL exit = 0: <inline asm>:1:2: error: [\s\S]+\nat 2:3 Assembly .+\nat 3:3 Undefined behavior: .+$/,
  },
  {
    name: "a line of another form is a mistake of the tests",
    code: `@data = global [4 x i16] [i16 1, i16 2, i16 3, i16 4]
@text = constant [3 x i8] c"Hi\\00"
@wide = global i64 -1
@third = global double 0.0
@own = internal global i32 5
declare i32 @printf(ptr, ...)
define i32 @main() {
  %second = getelementptr i16, ptr @data, i32 1
  store i16 7, ptr %second
  %n = load i32, ptr @own
  store i32 %n, ptr @own
  %third = fdiv double 1.0, 3.0
  store double %third, ptr @third
  call i32 (ptr, ...) @printf(ptr @text)
  ret i32 3
}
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
    code: `@data = global [4 x i16] [i16 1, i16 2, i16 3, i16 4]
@text = constant [3 x i8] c"Hi\\00"
@wide = global i64 -1
@third = global double 0.0
@own = internal global i32 5
declare i32 @printf(ptr, ...)
define i32 @main() {
  %second = getelementptr i16, ptr @data, i32 1
  store i16 7, ptr %second
  %n = load i32, ptr @own
  store i32 %n, ptr @own
  %third = fdiv double 1.0, 3.0
  store double %third, ptr @third
  call i32 (ptr, ...) @printf(ptr @text)
  ret i32 3
}
`,
    tests: `# nothing
`,
    gives: `error
FAIL tests.txt: no test ran`,
  },
  {
    name: "a program for 64 bits",
    code: `target triple = "x86_64-unknown-linux-gnu"
@total = global i64 0
define i32 @main() {
  store i64 -6, ptr @total
  ret i32 0
}
`,
    tests: `@total = -6
`,
    gives: `ok
ok @total = -6`,
  },
]);
