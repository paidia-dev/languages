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
import { Client } from "code-playgrounds/conformance";
import { startNodeWorker } from "code-playgrounds/conformance";
import { checkItem, type Manifest, METHODS, type ProduceResult } from "@code-playgrounds/protocol";

const [dir, examples] = process.argv.slice(2);
if (!dir || !examples) throw new Error("usage: check.ts <package-dir> <examples-dir>");

const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as Manifest;
const variant = manifest.workers.find((w) => w.serves.includes("lsp"))?.variants[0];
if (!variant) throw new Error("the package has no worker serving lsp");

const worker = startNodeWorker(dir, variant);
await worker.ready;
const client = new Client(worker.channel);
await client.request(
  "initialize",
  { processId: null, rootUri: null, capabilities: {} },
  { timeoutMs: 120_000 },
).result;

interface Diagnostic {
  range: { start: { line: number; character: number } };
  severity: number;
  code: string;
  message: string;
}

let count = 0;
/** Opens a document; resolves to its uri and the diagnostics the worker publishes. */
function open(text: string): Promise<{ uri: string; diagnostics: Diagnostic[] }> {
  const uri = `playground:///check/p${++count}.rs`;
  return new Promise((resolve) => {
    const off = client.onNotification("textDocument/publishDiagnostics", (p) => {
      const params = p as { uri: string; diagnostics: Diagnostic[] };
      if (params.uri !== uri) return;
      off();
      resolve({ uri, diagnostics: params.diagnostics });
    });
    client.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "rust", version: 1, text },
    });
  });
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
const shapes = await read("shapes.rs");
{
  const { diagnostics } = await open(shapes);
  expect("shapes.rs: no diagnostics", diagnostics.length === 0, () => show(diagnostics).join("\n"));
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

// Hover shows the standard library's documentation.
{
  const { uri } = await open(shapes);
  const rows = shapes.split("\n");
  const row = rows.findIndex((l) => l.includes("Vec<Box<dyn Shape>>"));
  const column = (rows[row] ?? "").indexOf("Box") + 1;
  const hover = await client.request<{ contents: { value: string } } | null>(
    "textDocument/hover",
    { textDocument: { uri }, position: { line: row, character: column } },
    { timeoutMs: 60_000 },
  ).result;
  const shown = JSON.stringify(hover?.contents ?? null);
  expect("hover on `Box`", shown.includes("Box"), () => shown);
}

// Macro expansion at the cursor.
{
  const { uri } = await open(macros);
  const line = macros.split("\n").findIndex((l) => l.includes("square!(4)"));
  const character = (macros.split("\n")[line] ?? "").indexOf("square!") + 2;
  const produced = await client.request<ProduceResult>(
    METHODS.produce,
    {
      output: "expand",
      textDocument: { uri },
      trigger: "demand",
      range: { start: { line, character }, end: { line, character } },
    },
    { timeoutMs: 60_000 },
  ).result;
  const items = (produced.items ?? []).map(checkItem);
  const code = items.find(
    (i) => typeof i !== "string" && i.kind === "application/vnd.playground.code+json",
  );
  const text = typeof code === "object" ? (code.data as { text: string }).text : "";
  expect("a macro expands at the cursor", /4\s*\*\s*4/.test(text), () => JSON.stringify(items));
}
{
  const { uri } = await open(macros);
  const produced = await client.request<ProduceResult>(
    METHODS.produce,
    {
      output: "expand",
      textDocument: { uri },
      trigger: "demand",
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
    },
    { timeoutMs: 60_000 },
  ).result;
  expect(
    "no macro, no expansion",
    produced.status === "ok" && (produced.items ?? []).every((i) => i.kind === "text/plain"),
    () => JSON.stringify(produced),
  );
}

await worker.terminate();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
