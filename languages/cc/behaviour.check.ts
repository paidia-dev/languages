/**
 * What a C or C++ package does beside the examples and the conformance kit's cases: how a program
 * that fails says why, the outputs that show clang's work, the standard library as a module, and
 * the editor's signatures and quick fixes. Run by the `c-behaviour` and `cpp-behaviour` checks,
 * under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/cc/behaviour.check.ts <c|cpp> <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [id, dir] = process.argv.slice(2);
if (!dir || (id !== "c" && id !== "cpp"))
  throw new Error("usage: behaviour.check.ts <c|cpp> <package-dir>");

const TIMEOUT = { timeoutMs: 300_000 };
let failed = 0;
function expect(name: string, got: string, want: string[]) {
  const missing = want.filter((text) => !got.includes(text));
  if (missing.length === 0) return console.log(`ok   ${name}`);
  failed++;
  console.log(`FAIL ${name}: no ${JSON.stringify(missing)} in\n${got}`);
}

interface Produces {
  name: string;
  output?: string;
  options?: Record<string, string>;
  text: string;
  /** The status, then texts of the items. */
  want: string[];
}

const SQUARE = `#include <${id === "c" ? "stdio.h" : "cstdio"}>
#define SQUARE(x) ((x) * (x))
int area(int side) { return SQUARE(side); }
int main() { printf("%d", area(3)); int unused; }
`;

const both: Produces[] = [
  {
    name: "a stack that overflows ends the program with the reason, after what it printed",
    text: `#include <stdio.h>
int deep(int n) { volatile char a[1000]; a[0] = n; return n < 0 ? 0 : deep(n + 1) + a[0]; }
int main() { printf("before"); return deep(0); }
`,
    want: ["error", "before", "the stack is full"],
  },
  {
    name: "a null pointer is undefined behaviour, with its place",
    text: "int main(int argc, char **argv) {\n  int *p = argc > 5 ? &argc : 0;\n  return *p;\n}\n",
    want: ["error", "3:10", "null pointer"],
  },
  {
    name: "an exit status other than 0 is an error",
    text: "int main() { return 3; }\n",
    want: ["error", "The program ended with status 3"],
  },
  {
    name: "clang's messages are an output",
    output: "compile",
    text: SQUARE,
    want: ["ok", "4:41", "unused variable", "-Wunused-variable"],
  },
  {
    name: "the WebAssembly of the reader's functions",
    output: "wasm",
    text: SQUARE,
    want: ["ok", "i32.mul", "end_function", '"mappings":[{'],
  },
  {
    name: "LLVM's IR, optimized as chosen",
    output: "llvm-ir",
    options: { optimize: "o0" },
    text: SQUARE,
    want: ["ok", "define hidden", "alloca i32", "mul nsw i32", '"mappings":[{'],
  },
  {
    name: "the preprocessed source",
    output: "preprocessed",
    text: SQUARE,
    want: ["ok", "return ((side) * (side));", "stdio", "lines"],
  },
];
const own: Record<typeof id, Produces[]> = {
  c: [
    {
      name: "longjmp",
      text: `#include <setjmp.h>
#include <stdio.h>
jmp_buf back;
void jump(void) { longjmp(back, 7); }
int main(void) {
  int n = setjmp(back);
  if (n == 0) jump();
  printf("back with %d", n);
}
`,
      want: ["ok", "back with 7"],
    },
  ],
  cpp: [
    {
      name: "an exception nobody catches",
      text: `#include <stdexcept>
int main() { throw std::runtime_error("no luck"); }
`,
      want: ["error", "terminating due to uncaught exception of type std::runtime_error: no luck"],
    },
    {
      name: "the standard library as a module",
      text: `import std;
int main() {
  std::vector words{3, 1, 2};
  std::ranges::sort(words);
  std::println("{}", words);
}
`,
      want: ["ok", "[1, 2, 3]"],
    },
  ],
};

const run = await startPackage(dir, { roles: ["outputs"], variant: 0 });
for (const { name, output = "run", options, text, want } of [...both, ...own[id]]) {
  const uri = run.open(text, { uri: "playground:///check/behaviour" });
  const { status, items } = await run.produce(
    {
      output,
      textDocument: { uri },
      trigger: output === "run" ? "run" : "demand",
      ...(options ? { options } : {}),
    },
    TIMEOUT,
  );
  run.notify("textDocument/didClose", { textDocument: { uri } });
  expect(name, [status, ...items.map((i) => JSON.stringify(i.data))].join("\n"), want);
}
await run.close();

const lsp = await startPackage(dir, { roles: ["lsp"], variant: 0 });
const uri = lsp.open("int add(int a, int b) { return a + b }\nint main() { return add(1, 2); }\n", {
  uri: "playground:///check/editor",
});
await lsp.diagnostics(uri, TIMEOUT);
const at = (line: number, character: number) => ({ line, character });
const range = { start: at(0, 36), end: at(0, 36) };
const actions = await lsp.request(
  "textDocument/codeAction",
  { textDocument: { uri }, range, context: { diagnostics: [] } },
  TIMEOUT,
);
expect("a fix of clang's is a quick fix", JSON.stringify(actions), ["insert ';'", '"newText":";"']);
const help = await lsp.request(
  "textDocument/signatureHelp",
  { textDocument: { uri }, position: at(1, 28) },
  TIMEOUT,
);
expect("the signature of a call, at its second argument", JSON.stringify(help), [
  "int add(int a, int b)",
  '"activeParameter":1',
]);
await lsp.close();

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
