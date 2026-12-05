/**
 * Checks the Typst package against its examples, under Node.js in the world the sandbox
 * frame gives the worker (the conformance kit's host). Run by the `typst-examples` check:
 *
 *   node languages/typst/check.ts <package-dir> <examples-dir>
 *
 * The kit proves the worker answers; this proves it answers rightly: each example
 * compiles to pages with drawn text (or fails where it should), the error has its range,
 * the outline has the headings, and columns count UTF-16 units. A document with no
 * glyphs would pass the kit, which only reads text items, so this looks for the drawn glyphs.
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
  message: string;
}

let count = 0;
/** Opens a document; resolves to its uri and the diagnostics the worker publishes. */
function open(text: string): Promise<{ uri: string; diagnostics: Diagnostic[] }> {
  const uri = `playground:///check/p${++count}.typ`;
  return new Promise((resolve) => {
    const off = client.onNotification("textDocument/publishDiagnostics", (p) => {
      const params = p as { uri: string; diagnostics: Diagnostic[] };
      if (params.uri !== uri) return;
      off();
      resolve({ uri, diagnostics: params.diagnostics });
    });
    client.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "typst", version: 1, text },
    });
  });
}

async function produce(uri: string, output: string): Promise<ProduceResult> {
  return await client.request<ProduceResult>(
    METHODS.produce,
    { output, textDocument: { uri }, trigger: "run" },
    { timeoutMs: 120_000 },
  ).result;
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
  ds.map((d) => `${d.range.start.line + 1}:${d.range.start.character + 1} ${d.message}`);
const read = (name: string) => readFile(join(examples, name), "utf8");
const pages = (r: ProduceResult) =>
  (r.items ?? []).filter((i) => i.kind === "image/svg+xml").map((i) => String(i.data));
/** Typst draws each glyph as a `<use>` of a shared path. */
const drawsText = (svg: string) => /<use [^>]*xlink:href="#g[0-9A-F]+"/.test(svg);

// The examples that compile: one page at least, with glyphs, and no error.
for (const example of manifest.examples.filter((e) => e.status !== "error")) {
  const { uri, diagnostics } = await open(await read(example.path.replace(/^examples\//, "")));
  const result = await produce(uri, "run");
  const drawn = pages(result);
  expect(
    `${example.path}: no errors`,
    diagnostics.every((d) => d.severity !== 1),
    () => show(diagnostics).join("\n"),
  );
  expect(
    `${example.path}: pages with text`,
    result.status === "ok" && drawn.length > 0 && drawn.every(drawsText),
    () => JSON.stringify(result).slice(0, 400),
  );
}

// The example that fails: its error at the line that causes it, and no pages.
{
  const { uri, diagnostics } = await open(await read("error.typ"));
  const text = (await read("error.typ")).split("\n");
  const line = text.findIndex((l) => l.includes('1 + "two"'));
  const result = await produce(uri, "run");
  expect(
    "error.typ: an error at its line",
    diagnostics.some((d) => d.severity === 1 && d.range.start.line === line),
    () => show(diagnostics).join("\n"),
  );
  expect(
    "error.typ: status error, no pages",
    result.status === "error" && pages(result).length === 0,
    () => JSON.stringify(result).slice(0, 400),
  );
}
{
  // A syntax error is found without a layout; the column counts UTF-16 units: an astral
  // character is two.
  const { diagnostics } = await open("😀 #let x = (1, 2\n");
  expect(
    "a syntax error, in UTF-16 columns",
    diagnostics.some((d) => d.severity === 1 && d.range.start.character === 12),
    () => show(diagnostics).join("\n"),
  );
}
{
  // A hidden file of the page is reachable by `#import`.
  const { uri } = await open('#import "setup.typ": greeting\n#greeting\n');
  const result = (await client.request<ProduceResult>(
    METHODS.produce,
    {
      output: "run",
      textDocument: { uri },
      trigger: "run",
      context: [{ name: "setup.typ", text: '#let greeting = "Hello"\n', role: "setup" }],
    },
    { timeoutMs: 120_000 },
  ).result) as ProduceResult;
  expect("a setup file is importable", result.status === "ok" && pages(result).length === 1, () =>
    JSON.stringify(result).slice(0, 400),
  );
}
{
  // Nothing outside the document: no clock, no files, no packages.
  const { diagnostics } = await open('#image("cat.png")\n');
  expect(
    "no file system",
    diagnostics.some((d) => d.severity === 1),
    () => show(diagnostics).join("\n"),
  );
  const packages = await open('#import "@preview/cetz:0.3.0"\n');
  expect(
    "no packages",
    packages.diagnostics.some((d) => d.severity === 1),
    () => show(packages.diagnostics).join("\n"),
  );
}

// The outline: the headings, nested.
{
  const { uri } = await open("= A\n== B\n== C\n= D\n");
  const result = await produce(uri, "outline");
  const item = (result.items ?? []).map(checkItem)[0];
  const tree = typeof item === "object" ? JSON.stringify(item.data) : String(item);
  expect(
    "outline: nested headings with ranges",
    ["A", "B", "C", "D", "range"].every((s) => tree.includes(s)),
    () => tree,
  );
}

// Hover and completion come from Typst's IDE library.
{
  const { uri } = await open("#lorem(5)\n");
  const hover = await client.request<{ contents: { value: string } } | null>(
    "textDocument/hover",
    { textDocument: { uri }, position: { line: 0, character: 3 } },
    { timeoutMs: 60_000 },
  ).result;
  const shown = JSON.stringify(hover?.contents ?? null);
  expect("hover on `lorem`", shown.includes("blind text"), () => shown);
}
{
  const { uri } = await open("#let value = 1\n#val\n");
  const completion = await client.request<{ items: { label: string }[] } | null>(
    "textDocument/completion",
    { textDocument: { uri }, position: { line: 1, character: 4 } },
    { timeoutMs: 60_000 },
  ).result;
  const labels = (completion?.items ?? []).map((i) => i.label);
  expect("completion of a defined name", labels.includes("value"), () =>
    labels.slice(0, 20).join(),
  );
}

await worker.terminate();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
