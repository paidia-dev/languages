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

/** An output's texts of a document, after `hidden` lines that the reader does not see. */
const texts = async (output: string, uri: string, code: string, hidden: number, more = {}) => {
  const opened = run.open(`${"// the page's own\n".repeat(hidden)}${code}`, { uri });
  const { items } = await run.produce(
    { output, textDocument: { uri: opened }, trigger: "run", firstLine: hidden, ...more },
    TIMEOUT,
  );
  run.notify("textDocument/didClose", { textDocument: { uri: opened } });
  return items.map((i) => (i.data as { text: string }).text).join("");
};

const WRONG = `#include <stdio.h>
int main() {
  int n = 2147483647, unused;
  printf("%d\\n", __LINE__);
  return n + 1;
}
`;
/** An error in the library, of which clang tells how it came there. */
const DEEP = `#include <algorithm>
#include <list>
int main() {
  std::list<int> l;
  std::sort(l.begin(), l.end());
}
`;
for (const [output, text] of [
  ...["run", "compile", "wasm", "llvm-ir", "preprocessed"].map((o) => [o, WRONG] as const),
  ...(id === "cpp" ? [["compile", DEEP] as const] : []),
])
  expect(
    `${output}: the texts count the reader's lines, not the hidden ones`,
    await texts(output, "playground:///check/hidden", text, 3),
    [await texts(output, "playground:///check/shown", text, 0)],
  );

// Two playgrounds of a page have one worker.
const ECHO = (name: string) => `#include <stdio.h>
int main(int argc, char **argv) {
  char line[80];
  for (int n = 0; n < 200; n++) printf("${name}");
  while (fgets(line, sizeof line, stdin)) printf("%s%s", line, argv[argc - 1]);
}
`;
const together = await Promise.all(
  ["a", "b"].map((name) =>
    texts("run", `playground:///${name}/main`, ECHO(name), 0, {
      stdin: `in ${name}\n`,
      argv: [`arg ${name}`],
    }),
  ),
);
expect(
  "two playgrounds run at once, each with its own input and output",
  JSON.stringify(together),
  [JSON.stringify(["a", "b"].map((name) => `${name.repeat(200)}in ${name}\narg ${name}`))],
);
await run.close();

const at = (line: number, character: number) => ({ line, character });
const spot = (line: number, character: number) => ({
  start: at(line, character),
  end: at(line, character),
});

// The editor's two workers: clangd, and clang where the browser cannot run that.
for (const [variant, worker] of ["clangd", "clang"].entries()) {
  const lsp = await startPackage(dir, { roles: ["lsp"], variant });
  const uri = lsp.open(
    "int add(int a, int b) { return a + b }\nint main() { return add(1, 2);  }\n",
    {
      uri: "playground:///check/editor",
    },
  );
  const diagnostics = await lsp.diagnostics(uri, TIMEOUT);
  const ask = async (method: string, params: object) =>
    JSON.stringify(
      await lsp.request(`textDocument/${method}`, { textDocument: { uri }, ...params }, TIMEOUT),
    );
  expect(
    `${worker}: a fix of clang's is a quick fix`,
    await ask("codeAction", { range: spot(0, 36), context: { diagnostics } }),
    ["insert ';'", '"newText":";"'],
  );
  expect(
    `${worker}: the signature of a call, at its second argument`,
    await ask("signatureHelp", { position: at(1, 28) }),
    ["add(int a, int b)", '"activeParameter":1'],
  );
  const twice = lsp.open("int x;\nint main() { return x; }\nfloat x;\n", {
    uri: "playground:///check/twice",
  });
  expect(
    `${worker}: a note shows the code it is about, and no line number`,
    JSON.stringify((await lsp.diagnostics(twice, TIMEOUT)).map((d) => d.message)),
    ['revious definition is here: int x;"]'],
  );
  if (worker === "clangd") {
    expect(
      "clangd: a function is renamed where it is defined and called",
      await ask("rename", { position: at(1, 22), newName: "sum" }),
      ['"start":{"character":4,"line":0}', '"start":{"character":20,"line":1}'],
    );
    expect(
      "clangd: a call leads to the definition",
      await ask("definition", { position: at(1, 22) }),
      [uri, '"start":{"character":4,"line":0}'],
    );
    expect(
      "clangd: an argument is shown with its parameter's name",
      await ask("inlayHint", { range: { start: at(0, 0), end: at(2, 0) } }),
      ["a:", "b:"],
    );
    expect(
      "clangd: the document is formatted",
      await ask("formatting", { options: { tabSize: 2, insertSpaces: true } }),
      ['"newText"'],
    );
    const print = lsp.open(`${SQUARE}int more() { return printf(`, {
      uri: "playground:///check/library",
    });
    await lsp.diagnostics(print, TIMEOUT);
    const help = await ask("signatureHelp", {
      textDocument: { uri: print },
      position: at(4, 27),
    });
    expect("clangd: a function of the C library is shown as its header has it", help, ["printf("]);
    expect(
      "clangd: a completion is the name, which the editor filters by, and its declaration",
      await ask("completion", {
        textDocument: { uri: print },
        position: at(4, 26),
        context: { triggerKind: 1 },
      }),
      ['"label":"printf"', '"detail":"int printf('],
    );
    if (help.includes("_Nonnull")) {
      failed++;
      console.log(`FAIL clangd: clang's _Nonnull is shown in\n${help}`);
    }
  }
  if (id === "cpp") {
    const module = lsp.open(
      'import std;\nint main() { std::println("{}", std::vector{1, 2}); }\n',
      {
        uri: "playground:///check/module",
      },
    );
    const errors = await lsp.diagnostics(module, TIMEOUT);
    expect(`${worker}: the standard library as a module`, `${errors.length} errors`, ["0 errors"]);
    expect(
      `${worker}: a name of the module`,
      await ask("hover", { textDocument: { uri: module }, position: at(1, 20) }),
      ["println"],
    );
  }
  await lsp.close();
}

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
