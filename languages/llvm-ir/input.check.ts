/**
 * Checks that the reader's input reaches a program: the `run` output takes `stdin` and `argv`, and
 * so does `interpreter`. Run by the `llvm-ir-input` check, under Node.js in the world the sandbox
 * frame gives a worker:
 *
 *   node languages/llvm-ir/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** Each byte of the input in brackets, then each argument on a line. */
const PROGRAM = `
@byte = constant [5 x i8] c"[%d]\\00"
declare i32 @getchar()
declare i32 @printf(ptr, ...)
declare i32 @puts(ptr)

define i32 @main(i32 %argc, ptr %argv) {
entry:
  br label %read
read:
  %c = call i32 @getchar()
  %end = icmp slt i32 %c, 0
  br i1 %end, label %arguments, label %print
print:
  call i32 (ptr, ...) @printf(ptr @byte, i32 %c)
  br label %read
arguments:
  %i = phi i32 [ 0, %read ], [ %next, %argument ]
  %more = icmp slt i32 %i, %argc
  br i1 %more, label %argument, label %done
argument:
  %at = getelementptr ptr, ptr %argv, i32 %i
  %text = load ptr, ptr %at
  call i32 @puts(ptr %text)
  %next = add i32 %i, 1
  br label %arguments
done:
  ret i32 0
}
`;

let failed = 0;
async function expect(
  output: string,
  name: string,
  input: { stdin?: string; argv?: string[] },
  want: string,
) {
  const uri = pkg.open(PROGRAM, { uri: "playground:///check/input" });
  const { status, items } = await pkg.produce(
    { output, textDocument: { uri }, trigger: "run", ...input },
    { timeoutMs: 120_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const printed = items
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => (i.data as { text: string }).text)
    .join("");
  if (status === "ok" && printed === want) return console.log(`ok   ${output}: ${name}`);
  failed++;
  console.log(`FAIL ${output}: ${name}: ${status} ${JSON.stringify(printed)}`);
}

for (const output of ["run", "interpreter"]) {
  await expect(
    output,
    "the input's bytes and the arguments reach the program",
    { stdin: "A\né", argv: ["two words", "x"] },
    "[65][10][195][169]main\ntwo words\nx\n",
  );
  await expect(output, "the next run sees neither", {}, "main\n");
}

await pkg.close();

/** Without an input the compiled program asks the reader, for 32 bits and for 64. */
for (const head of ["", 'target triple = "x86_64-unknown-linux-gnu"\n']) {
  const asking = await startPackage(dir, {
    roles: ["outputs"],
    variant: 0,
    features: { input: ["A", "é"] },
  });
  const uri = asking.open(head + PROGRAM, { uri: "playground:///check/asks" });
  const { items } = await asking.produce(
    { output: "run", textDocument: { uri }, trigger: "run" },
    { timeoutMs: 120_000 },
  );
  await asking.close();
  const printed = items.map((i) => (i.data as { text?: string }).text ?? "").join("");
  const name = `run: asks the reader for each line, with ${head === "" ? 32 : 64} bits`;
  if (printed === "[65][10][195][169][10]main\n") console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${JSON.stringify(printed)}`);
  }
}

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
