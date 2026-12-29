/**
 * Runs the Koka package's examples through its compiler worker, under Node.js
 * in the world the sandbox frame gives it (the conformance kit's host), and
 * compares each with its `.expected` file. Run by the `koka-examples` check:
 *
 *   node languages/koka/check.ts <package-dir> <examples-dir> [<verdicts-dir> <package-with-sources>]
 *
 * Every `<name>.kk` of the examples directory runs twice (a second run shows
 * that runs do not affect each other), with `<name>.stdin` as its input if there
 * is one. A program that compiles prints its text, which must equal
 * `<name>.expected`. A name ending in `error` must fail to compile instead: its
 * `.expected` lists the diagnostics, one per line, as `line:column severity:
 * first line of the message`. (The conformance kit takes only examples that run,
 * so these are checked here.)
 * An example with a `<name>.diagnostics` file also has its diagnostics (any
 * severity, same format) compared, and one with a `<name>.compile` file has the
 * `compile` output's text compared (the compiler's own rendering of its messages).
 * The fixed programs after that cover warnings, an exception the program does
 * not handle, a program that waits, one without `main`, `trace`, what a
 * playground lacks (files, processes), the end of the input, how a failure at
 * run time reads, that a program finds nothing of the one before, the memory of
 * 200 runs, and the language server's diagnostics for a `fip` function that is
 * not one.
 *
 * With a third argument, the verdicts directory: every `<name>.kk` in it runs
 * and is compared with `<name>.native`, what native Koka 3.2.9 made of it
 * (`ok` or `error` on the first line, then the program's output). A name in
 * KNOWN_DIFFERENCES differs on purpose: it must still differ from native, so
 * that a fix is noticed, and equal `<name>.expected`. The fourth is a package
 * with a module of a site's own (fixtures/state.kk), which must find its state
 * new in each run.
 */
import { access, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { itemsToText, startPackage } from "@paidia/core/conformance";
import { startSessions } from "../sessions.ts";

const [dir, examples, verdicts, withSources] = process.argv.slice(2);
if (!dir || !examples)
  throw new Error(
    "usage: check.ts <package-dir> <examples-dir> [<verdicts-dir> <package-with-sources>]",
  );

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

interface Run {
  status: string;
  text: string;
  /** What the program printed, in the pieces it was sent in. */
  prints: string[];
  stderr: string;
  diagnostics: string[];
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

let count = 0;
async function run(code: string, output = "run", stdin?: string): Promise<Run> {
  const uri = pkg.open(code, { uri: `playground:///check/p${++count}.kk` });
  const { status, items } = await pkg.produce(
    {
      output,
      textDocument: { uri },
      trigger: output === "run" ? "run" : "demand",
      ...(stdin !== undefined && { stdin }),
    },
    { timeoutMs: 120_000 },
  );
  const diagnostics = items
    .filter((i) => i.kind === "application/vnd.playground.diagnostics+json")
    .flatMap(
      (i) =>
        i.data as {
          range: { start: { line: number; character: number } };
          severity: number;
          message: string;
        }[],
    )
    .map(
      (d) =>
        `${d.range.start.line + 1}:${d.range.start.character + 1} ${d.severity === 1 ? "error" : "warning"}: ${d.message.split("\n")[0]}`,
    );
  const plain = items.filter((i) => i.kind === "text/plain").map((i) => i.data as string);
  return {
    status,
    text: output === "run" ? itemsToText(items) : plain.join(""),
    prints: items.filter((i) => i.kind === "text/x-ansi").map((i) => itemsToText([i])),
    stderr: items
      .filter((i) => i.kind === "text/x-ansi")
      .map((i) => i.data as { stream?: string; text: string })
      .filter((d) => d.stream === "stderr")
      .map((d) => d.text)
      .join(""),
    diagnostics,
  };
}

let failed = 0;
function expect(name: string, condition: boolean, detail: () => string) {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${detail()}`);
  }
}

const names = (await readdir(examples)).filter((f) => f.endsWith(".kk")).map((f) => f.slice(0, -3));
for (const name of names.sort()) {
  const code = await readFile(join(examples, `${name}.kk`), "utf8");
  const expected = await readFile(join(examples, `${name}.expected`), "utf8");
  const fails = name.endsWith("error");
  const input = join(examples, `${name}.stdin`);
  const stdin = (await exists(input)) ? await readFile(input, "utf8") : undefined;
  for (const round of [1, 2]) {
    const got = await run(code, "run", stdin);
    const shown = fails ? `${got.diagnostics.join("\n")}\n` : got.text;
    expect(
      `examples/${name} (run ${round})`,
      shown === expected && got.status === (fails ? "error" : "ok"),
      () =>
        `status ${got.status}, got ${JSON.stringify(shown)}, expected ${JSON.stringify(expected)}`,
    );
  }
  if (await exists(join(examples, `${name}.diagnostics`))) {
    const wanted = await readFile(join(examples, `${name}.diagnostics`), "utf8");
    const got = await run(code);
    expect(
      `examples/${name} diagnostics`,
      `${got.diagnostics.join("\n")}\n` === wanted,
      () => `got ${JSON.stringify(got.diagnostics)}, expected ${JSON.stringify(wanted)}`,
    );
  }
  if (await exists(join(examples, `${name}.compile`))) {
    const wanted = await readFile(join(examples, `${name}.compile`), "utf8");
    const got = await run(code, "compile");
    expect(
      `examples/${name} compile output`,
      got.text === wanted && got.status === (fails ? "error" : "ok"),
      () =>
        `status ${got.status}, got ${JSON.stringify(got.text)}, expected ${JSON.stringify(wanted)}`,
    );
  }
}

{
  const got = await run('fun main()\n  val x = 1\n  println("unused")\n');
  expect(
    "a program that compiles, with no message",
    got.status === "ok" && got.text === "unused\n",
    () => JSON.stringify(got),
  );
}
{
  const got = await run('fun main()\n  println("before")\n  throw("boom")\n  println("after")\n');
  expect(
    "an exception the program does not handle",
    got.text === "before\nuncaught exception: boom\n",
    () => JSON.stringify(got),
  );
}
{
  const got = await run(
    'import std/async\nimport std/time/duration\n\nfun main()\n  println("one")\n  wait(100.milli-seconds)\n  println("two")\n',
  );
  expect(
    "a program that waits: all it prints, each text when it comes",
    got.status === "ok" && got.text === "one\ntwo\n" && got.prints.includes("one\n"),
    () => JSON.stringify(got),
  );
}
/** The layout compares the columns of two lines, so the server and the compiler must count alike. */
const ALIGNED = `fun twice(s : string, f : () -> console ()) : console ()
  f()

fun main()
  twice("é😀") { println("a")
                 println("b") }
`;
/** The programs whose words are the runtime's, or ours: the status, all they print, and the diagnostics. */
const RUNTIME: [
  name: string,
  code: string,
  status: string,
  text: string,
  diagnostics?: string[],
][] = [
  [
    "an assertion names its line",
    'fun main()\n  println("before")\n  assert("small", 2 < 1)\n',
    "error",
    "before\nfatal error: main.kk(3): assertion failed: small\n",
    ["3:3 error: fatal error: main.kk(3): assertion failed: small"],
  ],
  [
    "a file is read",
    'import std/os/file\nimport std/os/path\n\nfun main()\n  println(read-text-file("a.txt".path))\n',
    "ok",
    "uncaught exception: unable to read text file a.txt: a playground has no files\n",
  ],
  [
    "a file is written",
    'import std/os/file\nimport std/os/path\n\nfun main()\n  write-text-file("a.txt".path, "x")\n',
    "ok",
    "uncaught exception: unable to create directory .: a playground has no files\n",
  ],
  [
    "a process is started",
    'import std/os/process\n\nfun main()\n  println(run-system("ls"))\n',
    "ok",
    "uncaught exception: a playground has no processes\n",
  ],
  [
    "an external of the reader's own without JavaScript",
    'extern foo() : int\n  c inline "1"\n\nfun main()\n  println(foo())\n',
    "error",
    "`foo` cannot run here: its `extern` declaration has no `js` line.\n",
    ["1:8 warning: parse warning: warning (line 2, column 14): unsupported external: foo"],
  ],
  [
    "a value that no pattern matches",
    "fun f(x : int) : exn int\n  match x\n    1 -> 2\n\nfun main()\n  println(f(3))\n",
    "ok",
    "uncaught exception: main(2, 3): f: pattern match failure\n",
    ["2:3 error: f: pattern match failure"],
  ],
  [
    "a line is read, and there is none",
    "import std/os/readline\n\nfun main()\n  println(readline())\n",
    "ok",
    "The program runs without input.\nuncaught exception: unable to read from stdin: the standard input is at its end\n",
  ],
  [
    "a recursion deeper than the stack",
    "fun sum(n : int) : div int\n  if n <= 0 then 0 else n + sum(n - 1)\n\nfun main()\n  println(sum(1000000))\n",
    "error",
    "The stack is exhausted: the recursion is deeper than the browser allows.\n",
  ],
  [
    "random numbers",
    "import std/num/random\n\nfun main()\n  println(random-int().show.count > 0)\n",
    "ok",
    "True\n",
  ],
  [
    "a mistake after a program with an import: nothing of that program",
    "fun main()\n  nosuch()\n",
    "error",
    "",
    ["2:3 error: type error: identifier nosuch cannot be found"],
  ],
  [
    "a mistake behind letters of several bytes",
    'fun main()\n  println("é😀" ++ zzz)\n',
    "error",
    "",
    ["2:20 error: type error: identifier zzz cannot be found"],
  ],
  [
    "a block set in to where its brace opens, behind letters of several bytes",
    ALIGNED,
    "ok",
    "a\nb\n",
  ],
  [
    "a program without main",
    'fun hello()\n  println("hi")\n',
    "error",
    "",
    ["1:1 error: the program has no `main` function"],
  ],
  [
    "a module that is not there",
    "import nope\nfun main()\n  ()\n",
    "error",
    "",
    ["1:8 error: build error: could not find module: nope (imported from main)"],
  ],
  // The first ends within a handler and with tracing off; the second finds neither.
  [
    "a program that turns tracing off",
    'fun main()\n  notrace()\n  trace("unseen")\n  throw("out")\n',
    "ok",
    "uncaught exception: out\n",
  ],
];
for (const [name, code, status, text, diagnostics = []] of RUNTIME) {
  const got = await run(code);
  expect(
    name,
    got.status === status &&
      got.prints.join("") === text &&
      JSON.stringify(got.diagnostics) === JSON.stringify(diagnostics),
    () => JSON.stringify(got),
  );
}
{
  const got = await run('fun main()\n  trace("a")\n  println("b")\n');
  expect("trace, a line of its own on stderr", got.text === "a\nb\n" && got.stderr === "a\n", () =>
    JSON.stringify(got),
  );
}

// The language server: the `fip` warnings while typing, with the compiler's text.
{
  const lsp = await startPackage(dir, { roles: ["lsp"], variant: 0 });
  const code = await readFile(join(examples, "fip-warning.kk"), "utf8");
  const uri = lsp.open(code, { uri: "playground:///check/lsp.kk" });
  const got = await lsp.diagnostics(uri, { timeoutMs: 120_000 });
  const fip = got.filter((d) => d.message.includes("fip fun stutter"));
  expect(
    "the language server reports the fip warnings",
    fip.length === 2 && fip.every((d) => d.severity === 2),
    () => JSON.stringify(got),
  );
  const [behind] = await lsp.diagnostics(
    lsp.open('fun main()\n  println("é😀" ++ zzz)\n', { uri: "playground:///check/behind.kk" }),
    { timeoutMs: 120_000 },
  );
  expect(
    "the language server's place behind letters of several bytes",
    behind?.range.start.character === 19 && behind.range.end.character === 22,
    () => JSON.stringify(behind),
  );
  const aligned = await lsp.diagnostics(
    lsp.open(ALIGNED, { uri: "playground:///check/aligned.kk" }),
    { timeoutMs: 120_000 },
  );
  expect(
    "the language server reads the layout behind letters of several bytes as a run does",
    aligned.length === 0,
    () => JSON.stringify(aligned),
  );
  const missing = await lsp.diagnostics(
    lsp.open("import nope\nfun main()\n  ()\n", { uri: "playground:///check/missing.kk" }),
    { timeoutMs: 120_000 },
  );
  expect(
    "the language server names a module that is not there, once",
    missing.map((d) => d.message).join() === "could not find module: nope (imported from missing)",
    () => JSON.stringify(missing),
  );
  await lsp.close();
}

// A run adds only the program's own modules to what the worker holds.
{
  const sessions = await startSessions(dir);
  await sessions.level(
    "memory",
    undefined,
    'import std/time\n\nfun main()\n  println("level")\n',
    /^level$/m,
    1,
  );
  if (!(await sessions.close())) failed++;
}

// A site's own module that keeps state, in the form the library's documents recommend and in others.
if (withSources) {
  const { produce, open, close } = await startPackage(withSources, {
    roles: ["outputs"],
    variant: 0,
  });
  for (const round of [1, 2]) {
    const uri = open("import state\n\nfun main()\n  println(bump())\n", {
      uri: `playground:///check/state${round}.kk`,
    });
    const { items } = await produce({ output: "run", textDocument: { uri }, trigger: "run" });
    expect(
      `a site's module finds its state new (run ${round})`,
      itemsToText(items) === "1 1 1\n",
      () => JSON.stringify(items),
    );
  }
  await close();
}

// Verdicts against native Koka's.
if (verdicts) {
  /** Programs on which the JavaScript backend (D23, D59) differs from the C backend, and why. */
  const KNOWN_DIFFERENCES: Record<string, string> = {
    "rbtree-fbip": "a self tail call reads a parameter after assigning it; the run refuses",
    interleave: "the same, in a call that swaps its lists; native prints [1,2,3,4,5,6]",
    "swap-loop": "the same; unchecked, the JavaScript prints (2,2) where native prints (2,1)",
  };
  for (const name of (await readdir(verdicts))
    .filter((f) => f.endsWith(".kk"))
    .map((f) => f.slice(0, -3))
    .sort()) {
    const code = await readFile(join(verdicts, `${name}.kk`), "utf8");
    const native = await readFile(join(verdicts, `${name}.native`), "utf8");
    const got = await run(code);
    const verdict = `${got.status === "ok" ? "ok" : "error"}\n${got.status === "ok" ? got.prints.join("") : ""}`;
    const nativeVerdict = native.startsWith("error") ? "error\n" : native;
    const known = KNOWN_DIFFERENCES[name];
    if (known === undefined)
      expect(
        `verdicts/${name} as native Koka`,
        verdict === nativeVerdict,
        () => `got ${JSON.stringify(verdict)}, native ${JSON.stringify(nativeVerdict)}`,
      );
    else {
      const expected = await readFile(join(verdicts, `${name}.expected`), "utf8");
      expect(
        `verdicts/${name} differs from native Koka (${known})`,
        verdict !== nativeVerdict && verdict === expected,
        () => `got ${JSON.stringify(verdict)}`,
      );
    }
  }
}

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
