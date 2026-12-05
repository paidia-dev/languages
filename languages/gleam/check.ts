/**
 * Checks the Gleam package's behaviour beyond the conformance kit's, under
 * Node.js in the world the sandbox frame gives a worker. Run by the
 * `gleam-behaviour` check:
 *
 *   node languages/gleam/check.ts <package-dir>
 *
 * The kit proves the workers answer; this proves what they answer: how a run
 * prints and fails, that every standard library module links, where an error is
 * underlined, and what hover and completion say.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { startNodeWorker } from "code-playgrounds/conformance";
import { Client } from "code-playgrounds/conformance";
import {
  checkItem,
  type Item,
  type Manifest,
  METHODS,
  type ProduceResult,
} from "@code-playgrounds/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: check.ts <package-dir>");

const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as Manifest;
const start = async (serves: "lsp" | "outputs") => {
  const variant = manifest.workers.find((w) => w.serves.includes(serves))?.variants[0];
  if (!variant) throw new Error(`the package has no worker serving ${serves}`);
  const worker = startNodeWorker(dir, variant);
  await worker.ready;
  const client = new Client(worker.channel);
  await client.request(
    "initialize",
    { processId: null, rootUri: null, capabilities: {} },
    { timeoutMs: 120_000 },
  ).result;
  return { worker, client };
};
const lsp = await start("lsp");
const run = await start("outputs");

interface Diagnostic {
  range: { start: { line: number; character: number }; end: { line: number; character: number } };
  severity: number;
  message: string;
}

let count = 0;
const open = (client: Client, text: string): string => {
  const uri = `playground:///check/p${++count}.gleam`;
  client.notify("textDocument/didOpen", {
    textDocument: { uri, languageId: "gleam", version: 1, text },
  });
  return uri;
};

/** The diagnostics the language worker publishes for `text`. */
function diagnose(text: string): Promise<{ uri: string; diagnostics: Diagnostic[] }> {
  const uri = `playground:///check/p${count + 1}.gleam`;
  return new Promise((resolve) => {
    const off = lsp.client.onNotification("textDocument/publishDiagnostics", (p) => {
      const params = p as { uri: string; diagnostics: Diagnostic[] };
      if (params.uri !== uri) return;
      off();
      resolve({ uri, diagnostics: params.diagnostics });
    });
    open(lsp.client, text);
  });
}

const streamed = new Map<string | number, Item[]>();
run.client.onNotification(METHODS.items, (p) => {
  const params = p as { request?: string | number; items?: unknown[] };
  if (params.request === undefined) return;
  const list = streamed.get(params.request) ?? [];
  for (const raw of params.items ?? []) {
    const item = checkItem(raw);
    if (typeof item !== "string") list.push(item);
  }
  streamed.set(params.request, list);
});

interface Produced {
  status: string;
  stdout: string;
  stderr: string;
  items: Item[];
}

/** Produces `output` for `text` in the run worker. */
async function produce(text: string, output = "run"): Promise<Produced> {
  const uri = open(run.client, text);
  const pending = run.client.request<ProduceResult>(
    METHODS.produce,
    { output, textDocument: { uri }, trigger: output === "run" ? "run" : "change" },
    { timeoutMs: 60_000 },
  );
  const result = await pending.result;
  const items = [...(streamed.get(pending.id) ?? [])];
  for (const raw of result.items ?? []) {
    const item = checkItem(raw);
    if (typeof item !== "string") items.push(item);
  }
  const text_ = (stream: string) =>
    items
      .filter((i) => i.kind === "text/x-ansi")
      .map((i) => i.data as { stream: string; text: string })
      .filter((d) => d.stream === stream)
      .map((d) => d.text)
      .join("");
  return { status: result.status, stdout: text_("stdout"), stderr: text_("stderr"), items };
}

let failed = 0;
function expect(name: string, condition: boolean, detail: () => string) {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${detail()}`);
  }
}
const show = (p: Produced) =>
  JSON.stringify({ ...p, items: p.status === "error" ? p.items : undefined });
const main = (body: string, imports = "import gleam/io\n") =>
  `${imports}\npub fn main() {\n${body}\n}\n`;

// What a run prints, and where.
{
  const p = await produce(
    main(
      '  io.print("a")\n  io.print("b")\n  io.println("c")\n  io.print_error("e")\n  io.println_error("f")',
    ),
  );
  expect(
    "print has no newline of its own; stderr is its own stream",
    p.status === "ok" && p.stdout === "abc\n" && p.stderr === "ef\n",
    () => show(p),
  );
}
{
  const p = await produce(main("  echo [1, 2]\n  Nil"));
  expect(
    "echo prints to stderr, with its place",
    p.status === "ok" && p.stderr.includes("src/main.gleam:4") && p.stderr.includes("[1, 2]"),
    () => show(p),
  );
}
{
  const p = await produce(main('  io.println("before")\n  panic as "boom"'));
  expect(
    "a panic: status error, its kind, message and place",
    p.status === "error" &&
      p.stdout === "before\n" &&
      /error: panic\nboom\n {2}at main\.main \(src\/main\.gleam:\d+\)/.test(p.stderr),
    () => show(p),
  );
}
{
  const p = await produce(main("  let assert Ok(x) = Error(1)\n  io.println(x)"));
  expect(
    "a failed `let assert`",
    p.status === "error" && p.stderr.includes("error: let_assert"),
    () => show(p),
  );
}
{
  const p = await produce("pub fn other() {\n  1\n}\n");
  expect("no main", p.status === "error" && p.stderr.includes("no `pub fn main()`"), () => show(p));
}
{
  const p = await produce("");
  expect(
    "an empty module has no main",
    p.status === "error" && p.stderr.includes("no `pub fn main()`"),
    () => show(p),
  );
}
{
  const body = '  io.println("héllo 😀 世界")';
  const first = await produce(main(body));
  const second = await produce(main(body));
  expect(
    "Unicode output, and the same run again after a failed one",
    first.status === "ok" &&
      first.stdout === "héllo 😀 世界\n" &&
      second.status === "ok" &&
      second.stdout === first.stdout,
    () => show(first) + show(second),
  );
}
{
  const p = await produce(
    '@external(javascript, "./x.mjs", "f")\nfn f() -> Int\n\npub fn main() {\n  f()\n}\n',
  );
  expect(
    "an import of a file that does not exist is an error of the run",
    p.status === "error" && p.stderr.includes("does not exist"),
    () => show(p),
  );
}
{
  const p = await produce(main('  let unused = 1\n  io.println("runs")'));
  expect("a warning does not stop the run", p.status === "ok" && p.stdout === "runs\n", () =>
    show(p),
  );
}

// Every module of the library links, through the one bundle.
{
  const p = await produce(
    main(
      [
        '  let d = dict.from_list([#("a", 1), #("b", 2)])',
        "  io.println(int.to_string(dict.size(d)))",
        "  io.println(int.to_string(set.size(set.from_list([1, 1, 2]))))",
        '  io.println(string_tree.to_string(string_tree.from_strings(["x", "y"])))',
        '  io.println(string.inspect(uri.parse("https://example.com/a?b=1")))',
        "  io.println(float.to_string(float.square_root(16.0) |> result.unwrap(0.0)))",
        "  io.println(bool.to_string(bool.and(True, option.is_some(option.Some(1)))))",
        "  io.println(string.inspect(order.negate(order.Lt)))",
        "  io.println(string.inspect(decode.run(dynamic.int(5), decode.int)))",
        "  io.println(string.inspect(bit_array.byte_size(<<1, 2, 3>>)))",
        "  io.println(string.inspect(pair.first(#(1, 2))))",
        "  io.println(string.inspect(function.identity(7)))",
        '  io.println(string.inspect(bytes_tree.byte_size(bytes_tree.from_string("hi"))))',
      ].join("\n"),
      [
        "bit_array",
        "bool",
        "bytes_tree",
        "dict",
        "float",
        "function",
        "int",
        "io",
        "list",
        "option",
        "order",
        "pair",
        "result",
        "set",
        "string",
        "string_tree",
        "uri",
      ]
        .map((m) => `import gleam/${m}\n`)
        .concat(["import gleam/dynamic\nimport gleam/dynamic/decode\n"])
        .join(""),
    ),
  );
  expect(
    "every library module links and runs",
    p.status === "ok" && p.stdout.split("\n").length > 10,
    () => show(p),
  );
}

// Generated code.
{
  const p = await produce(main('  io.println("x")'), "javascript");
  const code = p.items.find((i) => i.kind === "application/vnd.playground.code+json");
  const text = (code?.data as { text?: string } | undefined)?.text ?? "";
  expect(
    "the javascript output is the generated module",
    p.status === "ok" && text.includes("export function main()") && text.includes("$io.println"),
    () => show(p) + text,
  );
}
{
  const p = await produce(main('  io.println("x")'), "erlang");
  const code = p.items.find((i) => i.kind === "application/vnd.playground.code+json");
  const data = code?.data as { language?: string; text?: string } | undefined;
  expect(
    "the erlang output is the generated module",
    p.status === "ok" &&
      data?.language === "erlang" &&
      data.text?.includes("-module(main).") === true,
    () => show(p),
  );
}
{
  const p = await produce(main('  let x: Int = "s"\n  x'), "javascript");
  expect("no code for a program with an error", p.status === "error" && p.items.length === 1, () =>
    show(p),
  );
}

// Diagnostics: where an error is underlined.
{
  const { diagnostics } = await diagnose(main('  let x: Int = "s"\n  x', ""));
  const error = diagnostics.find((d) => d.severity === 1);
  expect(
    "a type error is underlined on the value",
    diagnostics.length === 1 &&
      error?.range.start.line === 2 &&
      error.range.start.character === 15 &&
      error.range.end.character === 18 &&
      error.message.startsWith("Type mismatch"),
    () => JSON.stringify(diagnostics),
  );
}
{
  // Columns count UTF-16 units: an astral character is two.
  const { diagnostics } = await diagnose(main('  let _ = "😀" + 1'));
  const error = diagnostics.find((d) => d.severity === 1);
  expect(
    "columns in UTF-16 units",
    error?.range.start.character === 10 && error.range.end.character === 14,
    () => JSON.stringify(diagnostics),
  );
}
{
  const { diagnostics } = await diagnose(main('  let unused = 1\n  io.println("x")'));
  expect("a warning is a warning", diagnostics.length === 1 && diagnostics[0]?.severity === 2, () =>
    JSON.stringify(diagnostics),
  );
}
{
  const { diagnostics } = await diagnose("pub fn main( {");
  expect(
    "a syntax error",
    diagnostics.some((d) => d.severity === 1),
    () => JSON.stringify(diagnostics),
  );
}
{
  const { diagnostics } = await diagnose(main("  int.to_string(1)", "import gleam/io\n"));
  expect(
    "an unknown module is an error",
    diagnostics.some((d) => d.severity === 1),
    () => JSON.stringify(diagnostics),
  );
}

// Hover and completion.
const at = (text: string, needle: string, shift = 0) => {
  const lines = text.split("\n");
  const line = lines.findIndex((l) => l.includes(needle));
  return { line, character: (lines[line] ?? "").indexOf(needle) + shift };
};
{
  const text = main("  list.map([1], fn(x) { x + 1 })", "import gleam/list\n");
  const { uri } = await diagnose(text);
  const hover = await lsp.client.request<{ contents: { value: string } } | null>(
    "textDocument/hover",
    { textDocument: { uri }, position: at(text, "list.map", 6) },
    { timeoutMs: 60_000 },
  ).result;
  const value = hover?.contents.value ?? "";
  expect(
    "hover: the type and the documentation of a library function",
    value.includes("fn(List(Int), fn(Int) -> Int) -> List(Int)") &&
      value.includes("Returns a new list"),
    () => value,
  );
}
{
  const text = main("  let n = 1 + 2\n  n");
  const { uri } = await diagnose(text);
  const hover = await lsp.client.request<{ contents: { value: string } } | null>(
    "textDocument/hover",
    { textDocument: { uri }, position: at(text, "n = 1", 0) },
    { timeoutMs: 60_000 },
  ).result;
  expect("hover: the type of a variable", hover?.contents.value.includes("Int") === true, () =>
    JSON.stringify(hover),
  );
}
const complete = async (text: string, position: { line: number; character: number }) => {
  const { uri } = await diagnose(text);
  const items = await lsp.client.request<{ label: string }[]>(
    "textDocument/completion",
    { textDocument: { uri }, position },
    { timeoutMs: 60_000 },
  ).result;
  return items.map((i) => i.label);
};
{
  const text = main("  list.", "import gleam/list\nimport gleam/io\n");
  const labels = await complete(text, at(text, "list.", 7));
  expect(
    "completion after `list.`",
    labels.includes("map") && labels.includes("fold") && !labels.includes("fn"),
    () => labels.slice(0, 20).join(" "),
  );
}
{
  const text = "import gleam/";
  const labels = await complete(text, { line: 0, character: text.length });
  expect(
    "completion after `import `",
    labels.includes("gleam/io") && labels.includes("gleam/list"),
    () => labels.join(" "),
  );
}
{
  const text = main("  ", "import gleam/io\n\ntype Shape {\n  Circle\n}\n");
  const labels = await complete(text, { line: 7, character: 2 });
  expect(
    "completion of names in the program",
    labels.includes("main") &&
      labels.includes("Circle") &&
      labels.includes("io") &&
      labels.includes("case"),
    () => labels.join(" "),
  );
}

await lsp.worker.terminate();
await run.worker.terminate();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
