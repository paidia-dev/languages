/**
 * Checks the WebAssembly package's behaviour beyond the conformance kit's,
 * under Node.js in the world the sandbox frame gives a worker. Run by the
 * `wat-behaviour` check:
 *
 *   node languages/wat/check.ts <package-dir>
 *
 * The kit proves the workers answer; this proves what they answer: which
 * functions a run calls and what it shows of them, the two imports,
 * each kind of trap and its place, the listing, and the editor's answers.
 */
import { startPackage } from "@paidia/core/conformance";
import type { Item, Range } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: check.ts <package-dir>");

const lsp = await startPackage(dir, { roles: ["lsp"], variant: 0 });
const run = await startPackage(dir, { roles: ["outputs"], variant: 0 });

interface Diagnostic {
  range: Range;
  message: string;
}

let count = 0;
const open = (pkg: typeof lsp, text: string): string =>
  pkg.open(text, { uri: `playground:///check/p${++count}.wat` });

async function diagnose(text: string): Promise<Diagnostic[]> {
  return (await lsp.diagnostics(open(lsp, text), { timeoutMs: 60_000 })) as Diagnostic[];
}

interface Produced {
  status: string;
  stdout: string;
  stderr: string;
  /** What was returned: `fib(3) i64 = 2`. */
  values: string[];
  problems: Diagnostic[];
  items: Item[];
}

async function produce(
  text: string,
  argv?: string[],
  output = "run",
  firstLine?: number,
): Promise<Produced> {
  const uri = open(run, text);
  const { status, items } = await run.produce(
    {
      output,
      textDocument: { uri },
      trigger: output === "run" ? "run" : "change",
      ...(argv ? { argv } : {}),
      ...(firstLine === undefined ? {} : { firstLine }),
    },
    { timeoutMs: 60_000 },
  );
  const stream = (name: string) =>
    items
      .filter((i) => i.kind === "text/x-ansi")
      .map((i) => i.data as { stream: string; text: string })
      .filter((d) => d.stream === name)
      .map((d) => d.text)
      .join("");
  return {
    status,
    stdout: stream("stdout"),
    stderr: stream("stderr"),
    values: items
      .filter((i) => i.kind === "application/vnd.playground.table+json")
      .flatMap((i) => (i.data as { rows: string[][] }).rows)
      .map(([what, type, value]) => `${what} ${type} = ${value}`),
    problems: items
      .filter((i) => i.kind === "application/vnd.playground.diagnostics+json")
      .flatMap((i) => i.data as Diagnostic[]),
    items,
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
const show = (p: unknown) => JSON.stringify(p, null, 1).slice(0, 3000);
/** The text of `source` a range covers. */
function covered(source: string, range: Range | undefined): string {
  if (!range) return "";
  const lines = source.split("\n");
  if (range.start.line !== range.end.line) return (lines[range.start.line] ?? "").trim();
  return (lines[range.start.line] ?? "").slice(range.start.character, range.end.character);
}

async function output(
  name: string,
  text: string,
  stdout: string,
  values: string[] = [],
  argv?: string[],
) {
  const p = await produce(text, argv);
  expect(
    name,
    p.status === "ok" &&
      p.stdout === stdout &&
      p.stderr === "" &&
      p.values.join("\n") === values.join("\n"),
    () => show(p),
  );
}

// What a run calls, and how it shows values.
await output(
  "every exported function without parameters, and the exported globals",
  `(module
  (global (export "answer") i32 (i32.const 42))
  (func (export "a") (result i32 f32) (i32.const -1) (f32.const 0.1))
  (func (export "b") (param i32))
  (func (export "c")))`,
  "",
  ["a() i32 f32 = (-1, 0.1)", "answer i32 = 42"],
);
await output(
  "main alone, and nothing said of what it does not return",
  `(module
  (import "console" "log" (func $log (param i64 f32 f64)))
  (func (export "other") (result i32) (i32.const 1))
  (func (export "main")
    (call $log (i64.const -9223372036854775808) (f32.const 3.14) (f64.const nan))))`,
  "-9223372036854775808 3.14 NaN\n",
);
await output(
  "a number shows in its own type, also where another import of log has another",
  `(module
  (import "console" "log" (func $f32 (param f32)))
  (import "console" "log" (func $f64 (param f64)))
  (func (export "main") (result f64)
    (call $f32 (f32.const 0.1))
    (call $f64 (f64.promote_f32 (f32.const 0.1)))
    (f64.promote_f32 (f32.const 0.1))))`,
  "0.1\n0.10000000149011612\n",
  ["main() f64 = 0.10000000149011612"],
);
await output(
  "what JavaScript cannot hold: its row says so, and the rest runs",
  `(module
  (global (export "g") v128 (v128.const i64x2 1 2))
  (func (export "v") (result v128) (v128.const i64x2 1 2))
  (func (export "e") (result exnref) (ref.null exn))
  (func (export "one") (result i32) (i32.const 1)))`,
  "",
  [
    "v() v128 = not called: it returns a v128, which only a module can hold: return its lanes",
    "e() exnref = not called: it returns an exception (exnref), which only a module can hold",
    "one() i32 = 1",
    "g v128 = only a module can read it",
  ],
);
await output(
  "main before _start",
  `(module
  (import "console" "log" (func $log (param i32)))
  (func (export "_start") (call $log (i32.const 1)))
  (func (export "main") (call $log (i32.const 2))))`,
  "2\n",
);
await output(
  "the start function, in a module that exports nothing",
  `(module
  (import "console" "log" (func $log (param i32)))
  (func $go (call $log (i32.const 7)))
  (start $go))`,
  "7\n",
);
await output(
  "a module with nothing to run",
  "(module)",
  "The module ran. It printed nothing and returned nothing.\n",
);
const FIB = `(module
  (func $fib (export "fib") (param $n i32) (result i64)
    (if (result i64) (i32.lt_u (local.get $n) (i32.const 2))
      (then (i64.extend_i32_u (local.get $n)))
      (else (i64.add
        (call $fib (i32.sub (local.get $n) (i32.const 1)))
        (call $fib (i32.sub (local.get $n) (i32.const 2))))))))`;
await output("a call as the arguments", FIB, "", ["fib(0x14) i64 = 6765"], ["fib", "0x14"]);
for (const [argv, message] of [
  [[], "such as: fib 1"],
  [["fib"], "fib takes 1 argument (param i32), got 0"],
  [["fib", "two"], '"two" is not an i32'],
  [["fib", "4294967296"], "4294967296 does not fit an i32"],
  [["fob"], 'exports no function "fob". It exports:\n  fib (param i32) (result i64)'],
] as [string[], string][]) {
  const p = await produce(FIB, argv);
  expect(
    `arguments [${argv.join(" ")}]: a message`,
    p.status === "error" && p.stderr.includes(message),
    () => show(p),
  );
}
await output(
  "text written in pieces, with a character cut in two",
  `(module
  (import "console" "write" (func $write (param i32 i32)))
  (memory (export "memory") 1)
  (data (i32.const 8) "h\\c3\\a9llo\\n")
  (func (export "main") (call $write (i32.const 8) (i32.const 2)) (call $write (i32.const 10) (i32.const 5))))`,
  "héllo\n",
);
await output(
  "text that ends within a character, before a log and at the end",
  `(module
  (import "console" "write" (func $write (param i32 i32)))
  (import "console" "log" (func $log (param i32)))
  (memory (export "memory") 1)
  (data (i32.const 8) "h\\c3")
  (func (export "main")
    (call $write (i32.const 8) (i32.const 2))
    (call $log (i32.const 1))
    (call $write (i32.const 8) (i32.const 2))))`,
  "h\uFFFD1\nh\uFFFD",
);
{
  const p = await produce(`(module
  (import "console" "write" (func $write (param i64 i64)))
  (memory (export "memory") i64 1)
  (func (export "main") (call $write (i64.const -1) (i64.const 1))))`);
  expect(
    "text past the end of a memory of i64",
    p.status === "error" && p.stderr.includes("got 1 bytes at 18446744073709"),
    () => show(p),
  );
}
{
  const source = '(module (import "env" "abort" (func (param i32))))';
  const p = await produce(source);
  expect(
    "an import that is not here: a message with those that are, at the import",
    p.status === "error" &&
      p.stderr.includes('no import "env" "abort" (func) here') &&
      p.stderr.includes('(import "console" "log"') &&
      p.problems[0]?.message.endsWith('import "console" "log" and "console" "write"') === true &&
      covered(source, p.problems[0]?.range).includes("env"),
    () => show(p),
  );
}

// Each trap by the standard's name, at its instruction.
const TRAPS: [string, string, string?][] = [
  ["unreachable", "(unreachable)"],
  ["integer divide by zero", "(drop (i32.div_u (i32.const 1) (i32.const 0)))"],
  ["integer divide by zero", "(drop (i64.rem_s (i64.const 1) (i64.const 0)))"],
  ["integer overflow", "(drop (i32.div_s (i32.const -2147483648) (i32.const -1)))"],
  [
    "integer overflow or invalid conversion to integer",
    "(drop (i32.trunc_f64_s (f64.const 1e10)))",
  ],
  ["out of bounds memory access", "(drop (i32.load (i32.const 65536)))", "(memory 1)"],
  ["undefined element", "(call_indirect (i32.const 9))", "(table 1 funcref)"],
  ["out of bounds table access", "(drop (table.get 0 (i32.const 9)))", "(table 1 funcref)"],
  ["null function reference", "(call_ref $t (ref.null $t))", "(type $t (func))"],
  ["null reference", "(drop (ref.as_non_null (ref.null func)))"],
  [
    "uninitialized element or indirect call type mismatch",
    "(call_indirect (param i32) (i32.const 1) (i32.const 0))",
    "(table funcref (elem $f)) (func $f)",
  ],
  [
    "null structure reference",
    "(drop (struct.get $s 0 (ref.null $s)))",
    "(type $s (struct (field i32)))",
  ],
  ["null array reference", "(drop (array.len (ref.null $a)))", "(type $a (array i32))"],
  [
    "out of bounds memory access",
    "(drop (array.new_data $a $d (i32.const 1) (i32.const 1)))",
    '(type $a (array i32)) (data $d "abc")',
  ],
  [
    "out of bounds table access",
    "(drop (array.new_elem $a $e (i32.const 0) (i32.const 1)))",
    "(type $a (array funcref)) (elem $e funcref)",
  ],
  [
    "out of bounds array access",
    "(drop (array.get $a (array.new_default $a (i32.const 1)) (i32.const 1)))",
    "(type $a (array i32))",
  ],
  [
    "cast failure",
    "(drop (ref.cast (ref i31) (struct.new_default $s)))",
    "(type $s (struct (field i32)))",
  ],
];
for (const [name, body, fields = ""] of TRAPS) {
  const source = `(module ${fields}\n  (func $inner\n    ${body})\n  (func (export "main") (call $inner)))`;
  const p = await produce(source);
  const line = p.problems[0]?.range.start.line;
  expect(
    `trap: ${name} (${body})`,
    p.status === "error" &&
      p.stderr.startsWith(`trap: ${name}\n  in $inner, line 3\n  in main, line 4\n`) &&
      line === 2 &&
      p.problems[0]?.message === name,
    () => show(p),
  );
}
{
  // The host puts a hidden setup and prelude before the reader's code (the framework's D49).
  const hidden = "(func $inner\n  unreachable)\n";
  const p = await produce(`${hidden}(func (export "main")\n  call $inner)`, undefined, "run", 2);
  expect(
    "lines count from the reader's code, and hidden ones are named",
    p.stderr === "trap: unreachable\n  in $inner, line 2 of the setup\n  in main, line 2\n" &&
      p.problems[0]?.range.start.line === 1,
    () => show(p),
  );
}
{
  const p = await produce('(module (func $f (export "main") (call $f)))');
  expect(
    "endless recursion",
    p.status === "error" &&
      p.stderr.startsWith("trap: call stack exhausted\n  in $f") &&
      p.stderr.endsWith("\n  and more\n"),
    () => show(p),
  );
}
{
  const p = await produce('(module (tag $t) (func (export "main") (throw $t)))');
  expect(
    "an uncaught exception",
    p.status === "error" && p.stderr.startsWith("error: an exception that nothing catches"),
    () => show(p),
  );
}

// The editor.
for (const [name, source, message, at] of [
  ["an unknown instruction", "(module\n  (func (i32.foo)))", "unknown operator", "i32.foo"],
  ["an unknown name", "(module\n  (func (call $nowhere)))", "unknown func", "$nowhere"],
  ["an unclosed field", "(module\n  (func", "expected `)`", ""],
  ["a type mismatch", "(module\n  (func (result i32)\n    (i64.const 1)))", "type mismatch", ""],
] as [string, string, string, string][]) {
  const found = await diagnose(source);
  expect(
    `${name}: one diagnostic at its place`,
    found.length === 1 &&
      found[0]?.message.includes(message) === true &&
      (at === "" || covered(source, found[0]?.range) === at),
    () => show(found) + show(covered(source, found[0]?.range)),
  );
}
{
  const found = await diagnose(
    "(module\n  (func (result i32) (f32.const 1))\n  (func (result i32) (f64.const 1)))",
  );
  expect(
    "an error in each of two functions",
    found.map((d) => d.range.start.line).join() === "1,2",
    () => show(found),
  );
}
{
  const source =
    "(module\n  (func $add (param $a i32) (result i32) (local.get $a))\n  (func (call $add)))";
  const uri = open(lsp, source);
  const ask = (method: string, line: number, character: number) =>
    lsp.request(`textDocument/${method}`, { textDocument: { uri }, position: { line, character } });
  const name = await ask("hover", 2, 16);
  expect(
    "hover on a name: its declaration",
    show(name).includes("(func $add (param $a i32) (result i32))"),
    () => show(name),
  );
  const label = open(lsp, "(module (func (block $l ;; br\n (br_on_cast $l anyref i31ref))))");
  const cast = await lsp.request("textDocument/hover", {
    textDocument: { uri: label },
    position: { line: 1, character: 5 },
  });
  expect("hover on br_on_cast: its label too", show(cast).includes("br_on_cast l t1 t2"), () =>
    show(cast),
  );
  const comment = await lsp.request("textDocument/completion", {
    textDocument: { uri: label },
    position: { line: 0, character: 29 },
  });
  expect("no completion in a comment", show(comment).includes('"label"') === false, () =>
    show(comment),
  );
  const items = (await ask("completion", 2, 16)) as
    | { label: string }[]
    | { items: { label: string }[] };
  const labels = (Array.isArray(items) ? items : items.items).map((i) => i.label);
  expect("after `call $`, functions alone", labels.join() === "$add", () => labels.join());
}

// The listing.
{
  const source = '(module\n  (func (export "f") (result i32)\n    (i32.const 42)))';
  const p = await produce(source, undefined, "binary");
  const [listing] = p.items.map(
    (i) => i.data as { text: string; mappings: { from: Range; to: Range }[] },
  );
  const { text, mappings } = listing ?? { text: "", mappings: [] };
  const line = text.split("\n").findIndex((l) => l.includes("i32.const 42"));
  const to = mappings.find((m) => m.from.start.line === line || m.to.start.line === line);
  expect(
    "the listing names the magic number, and links an instruction to its text",
    p.status === "ok" && text.startsWith("000000  00 61 73 6d") && line > 0 && to !== undefined,
    () => show(p),
  );
}

// The host's time limit ends the module, and the kit's copy of the worker with it.
{
  const shown: Item[] = [];
  const text = `(module
  (import "console" "log" (func $log (param i32)))
  (func (export "_start")
    (call $log (i32.const 1))
    (call $log (i32.const 2))
    (loop $forever (br $forever))))`;
  const ended = await run
    .produce(
      { output: "run", textDocument: { uri: open(run, text) }, trigger: "run" },
      { timeoutMs: 5_000, onItems: (items) => shown.push(...items) },
    )
    .then(
      ({ status }) => status,
      (error: { code?: string }) => error.code ?? String(error),
    );
  const printed = shown.map((i) => (i.data as { text: string }).text).join("");
  expect(
    "what a module printed before it computes for ever is shown",
    ended === "timeout" && printed === "1\n2\n",
    () => `${ended} ${JSON.stringify(printed)}`,
  );
}

lsp.close();
run.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
