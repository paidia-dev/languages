/**
 * Checks the Rust package's analysis against its examples, under Node.js in
 * the world the sandbox frame gives the worker (the conformance kit's host).
 * Run by the `rust-examples` check:
 *
 *   node languages/rust/check.ts <package-dir> <examples-dir>
 *
 * The kit proves the worker answers; this proves it answers rightly, which is
 * where a gap in the standard library's sources shows: a program that rustc
 * accepts must get no diagnostic (a hash map whose types do not infer was
 * one), and each erroneous one must get its error, and only that.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";

const [dir, examples] = process.argv.slice(2);
if (!dir || !examples) throw new Error("usage: check.ts <package-dir> <examples-dir>");

// One worker serves `lsp` and `outputs`.
const pkg = await startPackage(dir, { variant: 0 });

interface Diagnostic {
  range: { start: { line: number; character: number } };
  severity: number;
  code: string;
  message: string;
}

interface Completion {
  insertTextFormat?: number;
  textEdit?: { newText: string };
}
type Completions = Completion[] | { items: Completion[] } | null;

let count = 0;
/** Opens a document; resolves to its uri and the diagnostics the worker publishes. */
async function open(text: string): Promise<{ uri: string; diagnostics: Diagnostic[] }> {
  const uri = pkg.open(text, { uri: `playground:///check/p${++count}.rs` });
  const diagnostics = (await pkg.diagnostics(uri, { timeoutMs: 300_000 })) as Diagnostic[];
  return { uri, diagnostics };
}

let failed = 0;
function expect(name: string, condition: boolean, detail: () => string) {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${detail()}`);
  }
}
const show = (ds: Diagnostic[]) =>
  ds.map((d) => `${d.range.start.line + 1}:${d.range.start.character + 1} ${d.code} ${d.message}`);

const read = (name: string) => readFile(join(examples, name), "utf8");

// Programs rustc accepts get no diagnostic.
const patterns = await read("patterns.rs");
{
  const { diagnostics } = await open(patterns);
  expect("patterns.rs: no diagnostics", diagnostics.length === 0, () =>
    show(diagnostics).join("\n"),
  );
}
const macros = await read("macros.rs");
{
  const { diagnostics } = await open(macros);
  expect("macros.rs: no diagnostics", diagnostics.length === 0, () => show(diagnostics).join("\n"));
}
for (const [name, text] of Object.entries({
  "hash maps infer through their types":
    'use std::collections::{HashMap, HashSet};\nfn main() {\n    let mut m = HashMap::new();\n    m.insert(1, "a");\n    let s: HashSet<String> = HashSet::new();\n    let n: HashMap<String, Vec<u8>> = HashMap::default();\n    let _ = (m, s, n);\n}\n',
  "shared state and threads":
    "use std::sync::{Arc, Mutex, mpsc};\nuse std::{cell::RefCell, rc::Rc, thread};\nfn main() {\n    let c = Arc::new(Mutex::new(0));\n    let c2 = Arc::clone(&c);\n    let h = thread::spawn(move || *c2.lock().unwrap() += 1);\n    h.join().unwrap();\n    let (tx, rx) = mpsc::channel();\n    tx.send(1).unwrap();\n    let _: i32 = rx.recv().unwrap();\n    let r = Rc::new(RefCell::new(vec![1]));\n    r.borrow_mut().push(2);\n}\n",
  "errors and traits":
    'use std::error::Error;\nfn parse(s: &str) -> Result<i64, Box<dyn Error>> {\n    let n: i64 = s.trim().parse()?;\n    if n < 0 { return Err("negative".into()); }\n    Ok(n)\n}\nfn main() { let _ = parse("1"); }\n',
})) {
  const { diagnostics } = await open(text);
  expect(name, diagnostics.length === 0, () => show(diagnostics).join("\n"));
}

// An erroneous program gets its error, and only that.
{
  const { diagnostics } = await open(await read("missing.rs"));
  expect(
    "missing.rs: one E0004, at the value that is matched",
    diagnostics.length === 1 &&
      diagnostics[0]?.code === "E0004" &&
      diagnostics[0].message.includes("Docked"),
    () => show(diagnostics).join("\n"),
  );
}
{
  const { diagnostics } = await open(await read("type-error.rs"));
  expect(
    "type-error.rs: one E0308, at the annotation's value",
    diagnostics.length === 1 && diagnostics[0]?.code === "E0308" && diagnostics[0].severity === 1,
    () => show(diagnostics).join("\n"),
  );
}
{
  const { diagnostics } = await open("fn main() {\n    let x = missing();\n}\n");
  expect(
    "an unresolved name",
    diagnostics.some((d) => d.code === "E0425"),
    () => show(diagnostics).join("\n"),
  );
}
{
  // The column counts UTF-16 units: an astral character is two.
  const { diagnostics } = await open('fn main() {\n    let s = "😀"; let n: i32 = "x";\n}\n');
  const d = diagnostics.find((x) => x.code === "E0308");
  expect("columns in UTF-16 units", d?.range.start.character === 31, () =>
    show(diagnostics).join("\n"),
  );
}

// Equal ones at one place are one.
{
  const { diagnostics } = await open("fn main() {\n    for _ in 5 {}\n}\n");
  expect(
    "a loop over a number: E0277, once",
    diagnostics.length === 1 && diagnostics[0]?.code === "E0277",
    () => show(diagnostics).join("\n"),
  );
}

// What the description and docs/languages.md say is not checked, among other things: rustc refuses the first ones
// and warns of the last. One that gets a diagnostic with newer crates leaves this list, and those texts.
for (const [name, text] of Object.entries({
  "a use after a move":
    'fn main() {\n    let s = String::from("a");\n    let t = s;\n    println!("{s}{t}");\n}\n',
  "a change while borrowed":
    'fn main() {\n    let mut v = vec![1];\n    let first = &v[0];\n    v.push(2);\n    println!("{first}");\n}\n',
  "a second value for an immutable variable":
    'fn main() {\n    let x = 1;\n    println!("{x}");\n    x = 2;\n    println!("{x}");\n}\n',
  "a change of an immutable variable": "fn main() {\n    let v = Vec::new();\n    v.push(1);\n}\n",
  "a lifetime left out":
    'fn f(a: &str, b: &str) -> &str {\n    if a > b { a } else { b }\n}\nfn main() {\n    f("", "");\n}\n',
  "a reference to a local":
    "fn f<'a>() -> &'a String {\n    let s = String::new();\n    &s\n}\nfn main() {\n    f();\n}\n",
  "a borrow that outlives its value":
    'fn main() {\n    let r;\n    {\n        let x = 5;\n        r = &x;\n    }\n    println!("{r}");\n}\n',
  "a variable without a value": 'fn main() {\n    let x: i32;\n    println!("{x}");\n}\n',
  "a private function": "mod m {\n    fn f() {}\n}\nfn main() {\n    m::f();\n}\n",
  "an operator on a type without it": "struct A;\nfn main() {\n    let _ = A + A;\n}\n",
  "a variable that nothing uses": "fn main() {\n    let x = 1;\n}\n",
})) {
  const { diagnostics } = await open(text);
  expect(`not checked: ${name}`, diagnostics.length === 0, () => show(diagnostics).join("\n"));
}

// Hover shows the standard library's documentation.
{
  const { uri } = await open(patterns);
  const rows = patterns.split("\n");
  const row = rows.findIndex((l) => l.includes("Vec<&str>"));
  const column = (rows[row] ?? "").indexOf("Vec") + 1;
  const hover = (await pkg.request(
    "textDocument/hover",
    { textDocument: { uri }, position: { line: row, character: column } },
    { timeoutMs: 60_000 },
  )) as { contents: { value: string } } | null;
  const shown = JSON.stringify(hover?.contents ?? null);
  expect("hover on `Vec`", shown.includes("contiguous growable array"), () => shown);
}

// A call is completed with a place to go on at for each argument (docs/plan.md L71): the editor needs both
// the places and the number that says that the text has them.
{
  const text = "fn add(left: i32, right: i32) -> i32 { left + right }\nfn six() -> i32 { ad";
  const { uri } = await open(text);
  const position = { line: 1, character: (text.split("\n")[1] ?? "").length };
  const answer = (await pkg.request(
    "textDocument/completion",
    { textDocument: { uri }, position },
    { timeoutMs: 60_000 },
  )) as Completions;
  const items = Array.isArray(answer) ? answer : (answer?.items ?? []);
  const call = items.find((i) => i.textEdit?.newText.startsWith("add("));
  expect(
    "a call is completed with a place for each argument",
    call?.insertTextFormat === 2 &&
      /^add\(\$\{1:left\}, \$\{2:right\}\)/.test(call.textEdit?.newText ?? ""),
    () => JSON.stringify(call ?? items.slice(0, 5)),
  );
}

// Macro expansion at the cursor.
{
  const { uri } = await open(macros);
  const line = macros.split("\n").findIndex((l) => l.startsWith("status! {"));
  const character = (macros.split("\n")[line] ?? "").indexOf("status!") + 2;
  const { items } = await pkg.produce(
    {
      output: "expand",
      textDocument: { uri },
      trigger: "demand",
      range: { start: { line, character }, end: { line, character } },
    },
    { timeoutMs: 60_000 },
  );
  const code = items.find((i) => i.kind === "application/vnd.playground.code+json");
  const text = code ? (code.data as { text: string }).text : "";
  expect("a macro expands at the cursor", /NotFound\s*=\s*404/.test(text), () =>
    JSON.stringify(items),
  );
}
{
  const { uri } = await open(macros);
  const produced = await pkg.produce(
    {
      output: "expand",
      textDocument: { uri },
      trigger: "demand",
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
    },
    { timeoutMs: 60_000 },
  );
  expect(
    "no macro, no expansion",
    produced.status === "ok" && produced.items.every((i) => i.kind === "text/plain"),
    () => JSON.stringify(produced),
  );
}

// What else the editor asks: a definition in the standard library with its text, uses and a new name.
{
  // Columns count UTF-16 units, also in what the analysis answers.
  const { uri } = await open(
    'fn twice(n: i32) -> i32 { n * 2 }\nfn main() {\n    let s = ("😀", twice(1)); let v = vec![twice(s.1)];\n    drop(v.iter());\n}\n',
  );
  const ask = (method: string, line: number, character: number, more: object = {}) =>
    pkg.request(
      method,
      { textDocument: { uri }, position: { line, character }, ...more },
      { timeoutMs: 60_000 },
    );
  const show = (value: unknown) => () => JSON.stringify(value);
  const at = (line: number, start: number) => ({
    start: { line, character: start },
    end: { line, character: start + 5 },
  });

  const [iter] = (await ask("textDocument/definition", 3, 12)) as {
    uri: string;
    range: { start: { line: number; character: number } };
  }[];
  const content = (await pkg.request(
    "workspace/textDocumentContent",
    { uri: iter?.uri },
    { timeoutMs: 60_000 },
  )) as { text: string } | null;
  const { line = 0, character = 0 } = iter?.range.start ?? {};
  expect(
    "a definition in the standard library, and its text",
    iter?.uri === "playground://outside/core/src/slice/mod.rs" &&
      content?.text.split("\n")[line]?.slice(character, character + 4) === "iter",
    show(iter),
  );

  const uses = await ask("textDocument/references", 0, 4, {
    context: { includeDeclaration: false },
  });
  const places = [at(2, 19), at(2, 43)];
  expect(
    "the uses of a function",
    JSON.stringify(uses) === JSON.stringify(places.map((range) => ({ uri, range }))),
    show(uses),
  );

  const renamed = await ask("textDocument/rename", 0, 4, { newName: "double" });
  const edits = [at(0, 3), ...places].map((range) => ({ range, newText: "double" }));
  expect(
    "a new name for a function",
    JSON.stringify(renamed) === JSON.stringify({ changes: { [uri]: edits } }),
    show(renamed),
  );
  const refused = [
    await ask("textDocument/rename", 0, 4, { newName: "1x" }),
    await ask("textDocument/prepareRename", 3, 12),
    await ask("textDocument/rename", 3, 12, { newName: "other" }),
  ];
  expect(
    "no new name for the library's",
    refused.every((answer) => answer === null),
    show(refused),
  );
}

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
