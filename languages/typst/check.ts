/**
 * Checks the Typst package against its examples, under Node.js in the world the sandbox
 * frame gives the worker (the conformance kit's host). Run by the `typst-examples` check:
 *
 *   node languages/typst/check.ts <package-dir> <examples-dir>
 *
 * The kit proves the worker answers; this proves it answers rightly: each example
 * compiles to pages with drawn text (or fails where it should), the error has its range,
 * the outline has the headings, a page has its words, and columns count UTF-16 units. A document with no
 * glyphs would pass the kit, which only reads text items, so this looks for the drawn glyphs.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type Produced, startPackage } from "@paidia/core/conformance";

const [dir, examples] = process.argv.slice(2);
if (!dir || !examples) throw new Error("usage: check.ts <package-dir> <examples-dir>");

// One worker serves `lsp` and `outputs`.
const pkg = await startPackage(dir, { variant: 0 });
const { manifest } = pkg;

interface Diagnostic {
  range: { start: { line: number; character: number } };
  severity: number;
  message: string;
}

let count = 0;
/** Opens a document; resolves to its uri and the diagnostics the worker publishes. */
async function open(
  text: string,
  files: { name: string; text: string }[] = [],
): Promise<{ uri: string; diagnostics: Diagnostic[] }> {
  const uri = pkg.open(text, {
    uri: `playground:///check/p${++count}.typ`,
    context: { files, firstLine: 0, codeStart: 0, afterLength: 0 },
  });
  const diagnostics = (await pkg.diagnostics(uri, { timeoutMs: 120_000 })) as Diagnostic[];
  return { uri, diagnostics };
}

function produce(uri: string, output: string): Promise<Produced> {
  return pkg.produce({ output, textDocument: { uri }, trigger: "run" }, { timeoutMs: 120_000 });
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
const pages = (r: Produced) =>
  r.items.filter((i) => i.kind === "image/svg+xml").map((i) => String(i.data));
/** Typst draws each glyph as a `<use>` of a shared path. */
const drawsText = (svg: string) => /<use [^>]*xlink:href="#g[0-9A-F]+"/.test(svg);

// The examples that compile: one page at least, with glyphs, and no error.
for (const example of manifest.examples.filter((e) => e.status !== "error")) {
  const own = (path: string) => read(path.replace(/^examples\//, ""));
  const files = await Promise.all(
    (example.files ?? []).map(async (f) => ({ name: f.path, text: await own(f.source) })),
  );
  const { uri, diagnostics } = await open(await own(example.path), files);
  const result = await produce(uri, "run");
  const drawn = pages(result);
  expect(`${example.path}: no errors and no warnings`, diagnostics.length === 0, () =>
    show(diagnostics).join("\n"),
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
  // A file that the page puts beside the code is reachable by `#import`.
  const files = [{ name: "setup.typ", text: '#let greeting = "Hello"\n' }];
  const uri = pkg.open('#import "setup.typ": greeting\n#greeting\n', {
    context: { firstLine: 0, codeStart: 0, afterLength: 0, files },
  });
  const result = await pkg.produce(
    {
      output: "run",
      textDocument: { uri },
      trigger: "run",
    },
    { timeoutMs: 120_000 },
  );
  expect(
    "a file beside the code is importable",
    result.status === "ok" && pages(result).length === 1,
    () => JSON.stringify(result).slice(0, 400),
  );
}
{
  // Nothing outside the document but the date: no files, no packages.
  const { diagnostics } = await open('#image("cat.png")\n');
  expect(
    "no file system",
    diagnostics.some((d) => d.severity === 1),
    () => show(diagnostics).join("\n"),
  );
  const packages = await open('#import "@preview/cetz:0.3.0"\n');
  expect(
    "no packages, and Typst says so",
    packages.diagnostics.some((d) => d.message.includes("a playground has no packages")),
    () => show(packages.diagnostics).join("\n"),
  );
}

// The words of a page: its picture is named by them, and the text output has all of them.
{
  const { uri } = await open(await read("headings.typ"));
  const [page] = pages(await produce(uri, "run"));
  const title = /^<svg [^>]*><title>([^<]*)<\/title>/.exec(page ?? "")?.[1] ?? "";
  expect(
    "a page is named by its first words",
    title.startsWith("1. Typst in the browser Typst is a markup language for documents."),
    () => title,
  );
}
/** The text output of a document. */
async function textOf(document: string): Promise<string> {
  const { uri } = await open(document);
  const { items } = await produce(uri, "text");
  return items.map((i) => String(i.data)).join("");
}
for (const [name, document, want] of [
  [
    "a paragraph is one line, however it is broken",
    '#set page(width: 5cm)\n#set par(justify: true)\n#set text(lang: "en", hyphenate: true)\n= A *bold* title\nIncomprehensibilities of representation, _well-known_ characteristics & \\<tags>.\n\nNext.\n',
    "A bold title\nIncomprehensibilities of representation, well-known characteristics & <tags>.\nNext.\n",
  ],
  [
    "a table's row is a line, and an equation is on its own",
    "#table(columns: 2, [Name], [Age], [Ada], [36])\nWith $x^2$ here:\n$ a / b $\n#pagebreak()\nB\n",
    "Name Age\nAda 36\nWith x2 here:\na b\n\nB\n",
  ],
  [
    "a row is a line where its cells are broken, but not after a cell of several lines",
    "#set page(width: 7cm)\n#table(columns: 3, [A name that is long], [Its long description here], [1], [Ada\n\nB], [], [2])\n",
    "A name that is long Its long description here 1\nAda\nB\n2\n",
  ],
  [
    "an address is whole, however narrow the page",
    "#set page(width: 5cm)\nSee https://example.com/a-very-long/path-with/many-parts/index.html now.\n",
    "See https://example.com/a-very-long/path-with/many-parts/index.html now.\n",
  ],
  [
    "so is a paragraph without spaces",
    "#set page(width: 3cm, margin: 2mm)\n#set text(30pt)\n吾輩は猫である。名前はまだ無い。*どこ*で生れたかとんと見当がつかぬ。\n",
    "吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。\n",
  ],
  ["code keeps its lines", "```py\n  if a:\n\n\n    b\n```\nc\n", "  if a:\n\n\n    b\nc\n"],
  [
    "a line of code that ends in a dash ends there",
    "```sql\nselect 1 --\nfrom t\n```\n```\nkey: |-\n  text\n-----\na\n```\n```\n-- doc -\nmain = pure ()\n```\n",
    "select 1 --\nfrom t\nkey: |-\n  text\n-----\na\n-- doc -\nmain = pure ()\n",
  ],
  [
    "so does a heading, a paragraph, an item, a block and a line that the writer ended",
    "= Part A -\nYes —\n\nNo.\n- A-\n- B-\n#block[C-]#block[D-\\\nE]\n",
    "Part A -\nYes —\nNo.\n• A-\n• B-\nC-\nD-\nE\n",
  ],
  [
    "a fraction does not break its sentence",
    "Let ($a/b$) or (#box[$a/b$]) be.\n",
    "Let (a b) or (a b) be.\n",
  ],
  [
    "an equation's own words stand for it, with the spaces of the source around them",
    '#math.equation(alt: "x squared", block: true, $x^2$)\nafter $y$, (#math.equation(alt: "a over b", $a / b$)) and #math.equation(alt: "zed", $z$).\n',
    "x squared\nafter y, (a over b) and zed.\n",
  ],
  [
    "the words of a figure and its image are read once, before its caption",
    `#figure(image(bytes("<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/>"), alt: "A dot"), alt: "A dot", caption: [Small])\n`,
    "A dot\nFigure 1: Small\n",
  ],
  ["today is the reader's date", "#datetime.today().display()\n", null],
  ["a document without a text says so", "#rect()\n", "The document has no text.\n"],
] as const) {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}\n`;
  const got = await textOf(document);
  expect(name, got === (want ?? today), () => JSON.stringify(got));
}
{
  // Characters that no font has are left out of the page: a warning at their place, not silence.
  const { diagnostics } = await open("Latin, Ελληνικά, Кириллица.\n\nHello 日本 and 日!\n");
  expect(
    "a script without a font is a warning at its place",
    JSON.stringify(show(diagnostics)) ===
      JSON.stringify(["3:7 the fonts of this text lack these characters: 日本"]),
    () => show(diagnostics).join("\n"),
  );
}

// The outline: the headings, nested.
{
  const { uri } = await open("= A\n== B\n== C\n= D\n");
  const result = await produce(uri, "outline");
  const item = result.items[0];
  const tree = item ? JSON.stringify(item.data) : String(item);
  expect(
    "outline: nested headings with ranges",
    ["A", "B", "C", "D", "range"].every((s) => tree.includes(s)),
    () => tree,
  );
}

// Hover and completion come from Typst's IDE library.
{
  const { uri } = await open("#lorem(5)\n");
  const hover = (await pkg.request(
    "textDocument/hover",
    { textDocument: { uri }, position: { line: 0, character: 3 } },
    { timeoutMs: 60_000 },
  )) as { contents: { value: string } } | null;
  const shown = JSON.stringify(hover?.contents ?? null);
  expect("hover on `lorem`", shown.includes("blind text"), () => shown);
}
{
  const { uri } = await open("#let value = 1\n#val\n");
  const completion = (await pkg.request(
    "textDocument/completion",
    { textDocument: { uri }, position: { line: 1, character: 4 } },
    { timeoutMs: 60_000 },
  )) as { items: { label: string }[] } | null;
  const labels = (completion?.items ?? []).map((i) => i.label);
  expect("completion of a defined name", labels.includes("value"), () =>
    labels.slice(0, 20).join(),
  );
}
{
  // The editor needs both the places to go on at and the number that says that the text has them.
  const { uri } = await open("#fo\n");
  const completion = (await pkg.request(
    "textDocument/completion",
    { textDocument: { uri }, position: { line: 0, character: 3 } },
    { timeoutMs: 60_000 },
  )) as {
    items: { label: string; insertTextFormat: number; textEdit: { newText: string } }[];
  } | null;
  const loop = completion?.items.find((i) => i.label === "for loop");
  expect(
    "a loop is completed with its places to go on at",
    loop?.insertTextFormat === 2 &&
      /^for \$\{1:value\} in \$\{2:.*\} \{\n\t\$\{3:\}\n/.test(loop.textEdit.newText),
    () => JSON.stringify(loop),
  );
}

// Typst keeps what it computed for the next compile. Without an end to that, these edits take gigabytes.
{
  const part = (i: number) =>
    `= Part ${i}\n#lorem(60)\n$ sum_(k=1)^${i} k $\n#table(columns: 3, ..range(9).map(n => [#(n * ${i})]))\n`;
  const body = Array.from({ length: 30 }, (_, i) => part(i)).join("");
  let typed = "";
  const uri = pkg.open(body, { uri: "playground:///check/typed.typ" });
  await pkg.diagnostics(uri, { timeoutMs: 120_000 });
  for (let version = 2; version <= 500; version++) {
    typed += "word "[version % 5];
    pkg.notify("textDocument/didChange", {
      textDocument: { uri, version },
      contentChanges: [{ text: `${body}${typed}` }],
    });
    // Its answer comes after the check of the edit.
    if (version % 20 === 0) await produce(uri, "outline");
  }
  const { status } = await produce(uri, "run");
  const megabytes = Math.round(process.memoryUsage().rss / 1e6);
  expect(
    "500 edits keep the memory level",
    status === "ok" && megabytes < 600,
    () => `${status}, ${megabytes} MB`,
  );
  console.log(`     ${megabytes} MB`);
}

// A document too large for the memory ends the worker, with the reason and not as `unreachable`.
{
  const { uri } = await open("= Before\n");
  pkg.notify("textDocument/didChange", {
    textDocument: { uri, version: 2 },
    contentChanges: [{ text: "#range(100000000).len()\n" }],
  });
  const said = await produce(uri, "run").then(JSON.stringify, String);
  expect("out of memory, in these words", said.includes("out of memory: the document"), () => said);
}

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
