/**
 * What a C or C++ package does beside the examples and the conformance kit's cases: how a program
 * that fails says why, the outputs that show clang's work, the standard library as a module, and
 * the editor's signatures and quick fixes. Run by the `c-behaviour` and `cpp-behaviour` checks,
 * under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/cc/behaviour.check.ts <c|cpp> <package-dir>
 */

import { startPackage } from "@paidia/core/conformance";
import type { Item, ServerDiagnostic } from "@paidia/protocol";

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
  /** The status, then texts of the items and of the places they link to. */
  want: string[];
}

const SQUARE = `#include <${id === "c" ? "stdio.h" : "cstdio"}>
#define SQUARE(x) ((x) * (x))
int area(int side) { return SQUARE(side); }
int main() { printf("%d", area(3)); int unused; }
`;

/** Texts that fill the browser's stack: clang ends on them, unless it says something before that. */
const TOO_DEEP = {
  cpp: "template<int N> struct Fact { static constexpr int v = N * Fact<N - 1>::v; };\nint main() { return Fact<5>::v; }\n",
  both: `int main() {\n  return 0${" + 1".repeat(20_000)};\n}\n`,
};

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
    name: "local variables that the stack has no room for",
    text: "int main() {\n  int a[3000000];\n  a[0] = 1;\n  return a[0];\n}\n",
    want: ["error", "the stack is full", "local variables too large for it"],
  },
  {
    name: "a null pointer is undefined behaviour, with its place",
    text: "int main(int argc, char **argv) {\n  int *p = argc > 5 ? &argc : 0;\n  return *p;\n}\n",
    want: ["error", "3:10", "null pointer", '"source":{"start":{"line":2,"character":9}'],
  },
  {
    name: "an exit status other than 0 is an error",
    text: "int main() { return 3; }\n",
    want: ["error", "The program ended with exit status 3."],
  },
  {
    name: "an exit status is cut to 8 bits, as a shell does",
    text: "int main() { return -1; }\n",
    want: ["error", "The program ended with exit status 255."],
  },
  {
    name: "a function that nothing defines, where it is called",
    text: "int lost(int);\nint main() {\n  return lost(1);\n}\n",
    want: ["error", "undefined symbol: lost", "3:10"],
  },
  {
    name: "a text without main",
    text: "int x;\n",
    want: ["error", "there is no function main, where a program starts"],
  },
  {
    name: "a main with one parameter",
    text: "int main(int argc) { return argc; }\n",
    want: ["error", "only one parameter on 'main'", "it takes none, or both"],
  },
  {
    name: "a main that takes the environment",
    text: `#include <stdio.h>
int main(int argc, char **argv, char **env) { printf("%d %s %d", argc, argv[0], env[0] != 0); }
`,
    want: ["ok", "1 main 0"],
  },
  {
    name: "C23's binary numbers, printed and read",
    text: `#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <wchar.h>
int main() {
  int n = 0;
  uint64_t m = 0;
  wchar_t wide[9];
  sscanf("0b101 0b110", "%i %" SCNb64, &n, &m);
  printf("%b %#b %08b %" PRIb8 " %#" PRIB64 "\\n", 10, 10, 5, 7, m);
  swprintf(wide, 9, L"%b", 9);
  printf("%d %ld %ls\\n", n, strtol("0b11", nullptr, 0), wide);
}
`,
    want: ["ok", "1010 0b1010 00000101 111 0B110", "5 3 1001"],
  },
  {
    name: "a file has the time it was written at, and the one a program gives it",
    text: `#include <fcntl.h>
#include <stdio.h>
#include <sys/stat.h>
#include <time.h>
int main() {
  struct stat s;
  fclose(fopen("notes", "w"));
  stat("notes", &s);
  long long age = time(0) - s.st_mtime;
  struct timespec times[2] = {{1, 0}, {1000, 0}};
  utimensat(AT_FDCWD, "notes", times, 0);
  stat("notes", &s);
  printf("%d %lld %lld", age >= 0 && age < 60, (long long)s.st_atime, (long long)s.st_mtime);
}
`,
    want: ["ok", "1 1 1000"],
  },
  {
    name: "memory freed twice",
    text: `#include <stdio.h>
#include <stdlib.h>
int main() {
  void *volatile p = malloc(8);
  printf("before\\n");
  free(p);
  free(p);
}
`,
    want: ["error", "before", "the heap is damaged"],
  },
  {
    name: "a local array written past its end",
    text: `#include <string.h>
int main(int argc, char **) {
  char name[4];
  strcpy(name, argc ? "too long for it" : "");
  return name[0] == 0;
}
`,
    want: ["error", "a local array was written past its end"],
  },
  {
    name: "a handler of SIGABRT that sets itself again and jumps back, at each abort",
    text: `#include <setjmp.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
jmp_buf back;
void handle(int) {
  signal(SIGABRT, handle);
  longjmp(back, 1);
}
int main() {
  static int n = 0;
  signal(SIGABRT, handle);
  if (setjmp(back)) printf("back %d ", ++n);
  if (n < 2) abort();
}
`,
    want: ["ok", "back 1 back 2"],
  },
  {
    name: "a variable of the program's own named as a function of the C library",
    text: `#include <assert.h>
double raise = 0.05;
int main() { assert(raise > 1); }
`,
    want: ["error", "Assertion failed: raise > 1", "Aborted"],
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
  {
    name: "a struct in memory, with its padding",
    output: "layout",
    text: "struct unused {\n  char kind;\n  double time;\n};\nint main() {}\n",
    want: [
      "ok",
      "<title>struct unused: 16 bytes, 7 bytes of padding</title>",
      ">time</text>",
      ">double</text>",
    ],
  },
];
const own: Record<typeof id, Produces[]> = {
  c: [
    {
      name: "a main that returns nothing",
      text: "void main() {}\n",
      want: ["error", "error: ", "return type of 'main' is not 'int'", "change return type"],
    },
    {
      name: "a function of the program's own named as one of the C library",
      text: `#include <assert.h>
#include <stdio.h>
#include <string.h>
void signal(const char *what) {
  char copy[16];
  strcpy(copy, what);
  puts(copy);
}
int main(void) {
  signal("own signal");
  assert(false);
}
`,
      want: ["error", "own signal", "Assertion failed: false", "Aborted"],
    },
    {
      name: "a handler of SIGABRT",
      text: `#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
void handle(int) { puts("handled"); }
int main(void) {
  signal(SIGABRT, handle);
  abort();
}
`,
      want: ["error", "handled", "Aborted"],
    },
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
    {
      name: "what POSIX adds to the headers of C",
      text: `#include <math.h>
#include <stdio.h>
int main(void) {
  char *line = nullptr;
  size_t room = 0;
  printf("%.3f %zd", M_PI, getline(&line, &room, stdin));
}
`,
      want: ["ok", "3.142 -1"],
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
      name: "a template without its base case",
      text: TOO_DEEP.cpp,
      want: ["error", "ecursive template instantiation exceeded maximum depth of 256", "1:6"],
    },
    {
      name: "a constexpr function without its base case",
      text: "constexpr int f(int n) { return f(n - 1); }\nconstexpr int a = f(1);\nint main() {}\n",
      want: ["error", "constexpr evaluation exceeded maximum depth of 256 calls", "2:1"],
    },
    ...Object.entries({
      mutex: "std::mutex m; m.lock(); m.lock();",
      atomic: "std::atomic<int> a{1}; a.wait(2); a.wait(1);",
      "64-bit atomic": "std::atomic<long long> a{1}; a.wait(1);",
      semaphore: "std::counting_semaphore<2> s{1}; s.acquire(); s.acquire();",
      latch: "std::latch l{2}; l.count_down(); l.wait();",
      barrier: "std::barrier b{2}; b.arrive_and_wait();",
    }).map(([what, waits]) => ({
      name: `a wait for a thread, of which there are none: ${what}`,
      text: `#include <atomic>
#include <barrier>
#include <cstdio>
#include <latch>
#include <mutex>
#include <semaphore>
int main() {
  std::printf("before");
  ${waits}
}
`,
      want: ["error", "before", "this waits for another thread, and there are none here"],
    })),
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

if (id === "cpp") {
  // The worker's first requests: each comes while the first one waits for the library's module.
  const outputs = ["run", "compile", "wasm", "llvm-ir", "preprocessed"];
  const text = 'import std;\n#include "who.h"\nint main() { std::print(WHO); }\n';
  const who = await Promise.all(
    outputs.map(async (output) => {
      const own = `#warning I am ${output}\n#define WHO "I am ${output}"\n`;
      const files = [{ name: "who.h", text: own }];
      const context = { firstLine: 0, codeStart: 0, afterLength: 0, files };
      const uri = run.open(text, { uri: `playground:///who-${output}/main`, context });
      const { items } = await run.produce(
        { output, textDocument: { uri }, trigger: "run" },
        TIMEOUT,
      );
      run.notify("textDocument/didClose", { textDocument: { uri } });
      const said = items.map((i) => JSON.stringify(i.data)).join("");
      return new Set([...said.matchAll(/I am ([\w-]+)/g)].map(([, name]) => name));
    }),
  );
  expect(
    "five playgrounds at once, each with its own file of the same name",
    who.map((names) => [...names].join("+")).join(),
    [outputs.join()],
  );
}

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
  const said = items.map(({ data, source }) => JSON.stringify({ data, source }));
  expect(name, [status, ...said].join("\n"), want);
}

if (id === "cpp") {
  // One head more than are kept precompiled, each used again.
  const heads = ["array", "bit", "limits", "numbers", "utility"];
  const all: string[] = [];
  for (const name of [...heads, ...heads]) {
    const uri = run.open(
      `#include <cstdio>\n#include <${name}>\nint main() { std::puts("${name}"); }\n`,
      { uri: "playground:///check/heads" },
    );
    const { items } = await run.produce(
      { output: "run", textDocument: { uri }, trigger: "run" },
      TIMEOUT,
    );
    run.notify("textDocument/didClose", { textDocument: { uri } });
    all.push(
      items
        .map((i) => (i.data as { text: string }).text)
        .join("")
        .trim(),
    );
  }
  expect("texts with more heads than are kept", all.join(), [[...heads, ...heads].join()]);
}

/** An output's texts of a document, after `hidden` lines that the reader does not see. */
const texts = async (output: string, uri: string, code: string, hidden: number, more = {}) => {
  const text = `${"// the page's own\n".repeat(hidden)}${code}`;
  run.open(text, { uri });
  const { items } = await run.produce(
    { output, textDocument: { uri, text, firstLine: hidden }, trigger: "run", ...more },
    TIMEOUT,
  );
  run.notify("textDocument/didClose", { textDocument: { uri } });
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
    [
      await texts(output, "playground:///check/shown", text, 0),
      ...(output === "run" ? ["signed integer overflow"] : []),
    ],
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

// A program that computes for ever: the host's time limit ends it.
const shown: Item[] = [];
const endless = run.open(
  `#include <stdio.h>
int main() {
  printf("one\\n");
  printf("two\\n");
  for (volatile int n = 0;; n = !n);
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
  [ended, ...shown.map((i) => (i.data as { text: string }).text)].join("|"),
  ["timeout|one\n|two\n"],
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
  const placesOf = async (uri: string) =>
    ((await lsp.diagnostics(uri, TIMEOUT)) as ServerDiagnostic[])
      .flatMap((d) => d.relatedInformation ?? [])
      .map(({ location: { uri, range }, message }) =>
        [uri, range.start.line, range.start.character, message].join(" "),
      );
  expect(`${worker}: a note leads to its place`, (await placesOf(twice)).join("\n"), [
    `${twice} 0 4 `,
    "revious definition is here",
  ]);
  const deep = lsp.open(TOO_DEEP.both, { uri: "playground:///check/deep" });
  const messages = async (uri: string) =>
    (await lsp.diagnostics(uri, TIMEOUT))
      .map((d) => `${d.range.start.line}:${d.range.start.character} ${d.message}`)
      .join("\n");
  expect(`${worker}: a text that is nested too deeply says so`, await messages(deep), [
    "nested too deeply for clang in this browser",
  ]);
  expect(
    `${worker}: the other documents are served as before`,
    await ask("hover", { position: at(1, 22) }),
    ["add"],
  );
  lsp.open("int right() { return wrong; }\n", { uri: deep });
  expect(`${worker}: the text is checked again once it changes`, await messages(deep), [
    "0:21",
    "wrong",
  ]);
  if (id === "cpp") {
    const template = lsp.open(TOO_DEEP.cpp, { uri: "playground:///check/template" });
    expect(`${worker}: a template without its base case`, await messages(template), [
      "0:59",
      "ecursive template instantiation exceeded maximum depth of 256",
    ]);
  }
  if (worker === "clangd") {
    // Before a rename all changed texts are checked: here clangd ends on the first of them.
    const third = lsp.open("int third;\n", { uri: "playground:///check/third" });
    await lsp.diagnostics(third, TIMEOUT);
    lsp.open(TOO_DEEP.both, { uri: deep });
    lsp.open("int third = lost;\n", { uri: third });
    await ask("rename", { position: at(1, 22), newName: "sum" });
    expect(
      "clangd: a text that waited for its check when clangd ended gets it",
      await messages(third),
      ["0:12", "lost"],
    );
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
  if (worker === "clangd") {
    // clangd has one index for all documents, and each is a program of its own.
    const declared = "int square(int a);\nint main() { return square(0); }\n";
    const defined = "int square(int a) { return a * a; }\nint main() { return square(3); }\n";
    const asked = "playground:///check/asked";
    const other = "playground:///check/other";
    const tell = (method: string, more: object, textDocument = {}) =>
      lsp.notify(`textDocument/${method}`, {
        textDocument: { uri: other, ...textDocument },
        ...more,
      });
    const files = [{ name: "square.h", text: "int square(int a) { return a * a; }\n" }];
    const context = { firstLine: 0, codeStart: 0, afterLength: 0, files };
    const included = '#include "square.h"\nint main() { return square(3); }\n';
    const states: [string, () => unknown][] = [
      ["defines it", () => lsp.diagnostics(lsp.open(defined, { uri: other }), TIMEOUT)],
      [
        "has another text",
        () => tell("didChange", { contentChanges: [{ text: "int x;\n" }] }, { version: 2 }),
      ],
      [
        "defines it again",
        () => tell("didChange", { contentChanges: [{ text: defined }] }, { version: 3 }),
      ],
      ["is closed", () => tell("didClose", {})],
      [
        "has it from a header",
        () => lsp.diagnostics(lsp.open(included, { uri: other, context }), TIMEOUT),
      ],
      ["is closed, with its header", () => tell("didClose", {})],
    ];
    for (const [what, text, position] of [
      ["declared", declared, at(1, 22)],
      ["defined", defined, at(0, 6)],
    ] as const) {
      const of = { textDocument: { uri: lsp.open(text, { uri: asked }) }, position };
      await lsp.diagnostics(asked, TIMEOUT);
      const answers = async () => [
        await ask("rename", { ...of, newName: "sq" }),
        await ask("definition", of),
        await ask("references", { ...of, context: { includeDeclaration: true } }),
      ];
      const alone = await answers();
      expect(`clangd: a function that is ${what} here is renamed`, alone.join("\n"), [
        '"newText":"sq"',
      ]);
      for (const [state, reach] of states) {
        await reach();
        expect(
          `clangd: a function that is ${what} here, while another document ${state}`,
          (await answers()).join("\n"),
          [alone.join("\n")],
        );
      }
      lsp.notify("textDocument/didClose", { textDocument: { uri: asked } });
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
