/**
 * Checks the Gleam package's behaviour beyond the conformance kit's, under
 * Node.js in the world the sandbox frame gives a worker. Run by the
 * `gleam-behaviour` check:
 *
 *   node languages/gleam/check.ts <package-dir>
 *
 * The kit proves the workers answer; this proves what they answer: how a run
 * prints and fails, that every standard library module links, where an error is
 * underlined, and what Gleam's language server says: hover, completion,
 * formatting, code actions, rename and references, in the reader's document.
 */
import { startPackage } from "@paidia/core/conformance";
import type { Item } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: check.ts <package-dir>");

const lsp = await startPackage(dir, { roles: ["lsp"], variant: 0 });
const run = await startPackage(dir, { roles: ["outputs"], variant: 0 });

interface Diagnostic {
  range: { start: { line: number; character: number }; end: { line: number; character: number } };
  severity: number;
  message: string;
}

let count = 0;
const open = (pkg: typeof lsp, text: string): string =>
  pkg.open(text, { uri: `playground:///check/p${++count}.gleam` });

/** The diagnostics the language worker publishes for `text`. */
async function diagnose(text: string): Promise<{ uri: string; diagnostics: Diagnostic[] }> {
  const uri = open(lsp, text);
  const diagnostics = (await lsp.diagnostics(uri, { timeoutMs: 60_000 })) as Diagnostic[];
  return { uri, diagnostics };
}

interface Produced {
  status: string;
  stdout: string;
  stderr: string;
  items: Item[];
}

/** Produces `output` for `code` in the run worker, with hidden lines around it. */
async function produce(
  code: string,
  output = "run",
  { setup = "", after = "" } = {},
): Promise<Produced> {
  const context = {
    firstLine: setup.split("\n").length - 1,
    codeStart: setup.length,
    afterLength: after.length,
    files: [],
  };
  const uri = run.open(`${setup}${code}${after}`, {
    uri: `playground:///check/p${++count}.gleam`,
    context,
  });
  const { status, items } = await run.produce(
    {
      output,
      textDocument: { uri },
      trigger: output === "run" ? "run" : "change",
    },
    { timeoutMs: 60_000 },
  );
  const text_ = (stream: string) =>
    items
      .filter((i) => i.kind === "text/x-ansi")
      .map((i) => i.data as { stream: string; text: string })
      .filter((d) => d.stream === stream)
      .map((d) => d.text)
      .join("");
  return { status, stdout: text_("stdout"), stderr: text_("stderr"), items };
}

let failed = 0;
function expect(name: string, condition: boolean, detail: () => string) {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${detail()}`);
  }
}
/** What a run marks: the line, from 1, the severity and the first line of the message. */
const marks = (p: Produced) =>
  p.items
    .filter((i) => i.kind.includes("diagnostics"))
    .flatMap((i) => i.data as Diagnostic[])
    .map((d) => `${d.range.start.line + 1} ${d.severity} ${d.message.split("\n")[0]}`)
    .join("; ");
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
  const p = await produce(main("  echo [Ok(1), Error(2)]\n  Nil"));
  expect(
    "echo prints to stderr, with its place, and the constructors by their names",
    p.status === "ok" &&
      p.stderr.includes("src/main.gleam:4") &&
      p.stderr.includes("[Ok(1), Error(2)]"),
    () => show(p),
  );
}
{
  const p = await produce(main('  io.println("before")\n  panic as "boom"'));
  expect(
    "a panic: status error, its kind, message and place, and a mark there",
    p.status === "error" &&
      p.stdout === "before\n" &&
      p.stderr === "error: panic: boom\n  at main.main (src/main.gleam:5)\n" &&
      marks(p) === "5 1 panic: boom",
    () => show(p),
  );
}
{
  const p = await produce(
    `fn find() { Error(1) }\n${main("  let assert Ok(x) = find()\n  io.println(x)")}`,
  );
  expect(
    "a failed `let assert` says the value that did not match",
    p.status === "error" &&
      p.stderr ===
        "error: Pattern match failed, no pattern matched the value.\nvalue: Error(1)\n  at main.main (src/main.gleam:5)\n",
    () => show(p),
  );
}
{
  // The setup's line comes first, and the reader counts from theirs.
  const p = await produce("pub fn main() {\n  assert next(1) == 3\n}\n", "run", {
    setup: "fn next(n: Int) { n + 1 }\n",
  });
  const less = await produce("pub fn main() {\n  let n = 1\n  assert n + 1 > 5\n}\n");
  expect(
    "a failed `assert` says both sides, as a page's test does, and counts the reader's lines",
    p.stderr === "error: expected 3, got 2\n  at main.main (src/main.gleam:2)\n" &&
      marks(p) === "3 1 expected 3, got 2" &&
      less.stderr ===
        "error: assertion failed: n + 1 > 5\nleft: 2\n  at main.main (src/main.gleam:3)\n",
    () => show(p) + show(less),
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
  expect(
    "a warning does not stop the run, and is told and marked with it",
    p.status === "ok" &&
      p.stdout === "runs\n" &&
      p.stderr.startsWith("src/main.gleam:4:7: warning: Unused variable\n") &&
      marks(p) === "4 2 Unused variable",
    () => JSON.stringify(p),
  );
  const hidden = await produce(main('  io.println("runs")'), "run", {
    setup: "fn helper() { 1 }\n",
  });
  expect("but not one of the hidden lines", hidden.stderr === "" && marks(hidden) === "", () =>
    JSON.stringify(hidden),
  );
  const after = await produce(main('  io.println("go")\n  end()'), "run", {
    after: '\nfn end() { panic as "over" }\n',
  });
  expect(
    "a failure in hidden lines is told by a name of theirs, and marks nothing",
    after.stderr === "error: panic: over\n  at main.end (after.gleam:1)\n" && marks(after) === "",
    () => JSON.stringify(after),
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

{
  // gleam_stdlib 1.3.2: on JavaScript, a replacement is the text itself (1.3.0 read `$&` as
  // the match, as JavaScript's `replaceAll` does).
  const p = await produce(
    main(
      '  io.println(string.replace("a.b", ".", "$&"))',
      "import gleam/io\nimport gleam/string\n",
    ),
  );
  expect("string.replace takes the replacement as text", p.stdout === "a$&b\n", () => show(p));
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
  // The server adds a warning's hint as a diagnostic of its own, as `gleam lsp` does.
  expect(
    "a warning is a warning, with its hint",
    diagnostics.map((d) => d.severity).join() === "2,4" &&
      diagnostics[1]?.message.includes("_unused") === true,
    () => JSON.stringify(diagnostics),
  );
}
{
  const { diagnostics } = await diagnose(main('  io.println("clean")'));
  expect("a clean program has no diagnostics", diagnostics.length === 0, () =>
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
/** A hover's Markdown: the server gives it as a string (LSP's `MarkedString`). */
const hover = async (uri: string, position: { line: number; character: number }) => {
  const answer = (await lsp.request(
    "textDocument/hover",
    { textDocument: { uri }, position },
    { timeoutMs: 60_000 },
  )) as { contents: string | { value: string } } | null;
  const contents = answer?.contents ?? "";
  return typeof contents === "string" ? contents : contents.value;
};
{
  const text = main("  list.map([1], fn(x) { x + 1 })", "import gleam/list\n");
  const { uri } = await diagnose(text);
  const value = await hover(uri, at(text, "list.map", 6));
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
  const value = await hover(uri, at(text, "n = 1", 0));
  expect("hover: the type of a variable", value.includes("Int"), () => value);
}
const complete = async (text: string, position: { line: number; character: number }) => {
  const { uri } = await diagnose(text);
  const items = (await lsp.request(
    "textDocument/completion",
    { textDocument: { uri }, position },
    { timeoutMs: 60_000 },
  )) as { label: string }[];
  return items.map((i) => i.label);
};
{
  const text = main("  list.", "import gleam/list\nimport gleam/io\n");
  const labels = await complete(text, at(text, "list.", 5));
  expect(
    "completion after `list.`",
    labels.includes("list.map") && labels.includes("list.fold") && !labels.includes("main"),
    () => labels.slice(0, 20).join(" "),
  );
}
{
  const text = "import gleam/l\n";
  const labels = await complete(text, { line: 0, character: text.length - 1 });
  expect(
    "completion of a module's name after `import`",
    labels.includes("gleam/io") && labels.includes("gleam/list"),
    () => labels.join(" "),
  );
}
{
  const text = main(
    "  let count = 1\n  let total = cou\n  total",
    "import gleam/io\n\ntype Shape {\n  Circle\n}\n",
  );
  const labels = await complete(text, at(text, "= cou", 5));
  expect(
    "completion of the program's names: a local variable, a constructor, an import's members",
    labels.includes("count") &&
      labels.includes("main") &&
      labels.includes("Circle") &&
      labels.includes("io.println"),
    () => labels.join(" "),
  );
}

// The language server's edits, on the reader's document.
interface Edit {
  range: { start: { line: number; character: number }; end: { line: number; character: number } };
  newText: string;
}
const ask = async (method: string, text: string, params: Record<string, unknown> = {}) => {
  const { uri } = await diagnose(text);
  return {
    uri,
    answer: await lsp.request(method, { textDocument: { uri }, ...params }, { timeoutMs: 60_000 }),
  };
};
{
  const { answer } = await ask("textDocument/formatting", "pub fn main(){\nlet x=1\nx}\n", {
    options: { tabSize: 2, insertSpaces: true },
  });
  const edits = answer as Edit[];
  expect(
    "formatting: the text as `gleam format` writes it",
    edits.length === 1 && edits[0]?.newText === "pub fn main() {\n  let x = 1\n  x\n}\n",
    () => JSON.stringify(edits),
  );
}
{
  const text = main('  let x = 1\n  io.println("x")');
  const { uri, answer } = await ask("textDocument/codeAction", text, {
    range: { start: at(text, "x = 1"), end: at(text, "x = 1") },
    context: { diagnostics: [] },
  });
  const actions = answer as { title: string; edit?: { changes?: Record<string, Edit[]> } }[];
  const discard = actions.find((a) => a.title === "Discard unused variable");
  expect(
    "a code action: its edit of the reader's document",
    discard?.edit?.changes?.[uri]?.[0]?.newText === "_" &&
      actions.some((a) => a.title === "Add type annotation"),
    () => JSON.stringify(actions),
  );
}
{
  const text = "fn double(x: Int) -> Int {\n  x * 2\n}\n\npub fn main() {\n  double(2)\n}\n";
  const position = at(text, "double(x", 0);
  const { uri, answer } = await ask("textDocument/rename", text, { position, newName: "twice" });
  const edits = (answer as { changes?: Record<string, Edit[]> } | null)?.changes?.[uri] ?? [];
  const references = (await lsp.request(
    "textDocument/references",
    { textDocument: { uri }, position, context: { includeDeclaration: true } },
    { timeoutMs: 60_000 },
  )) as { uri: string; range: Edit["range"] }[];
  expect(
    "rename and references: the definition and the call",
    edits.map((e) => `${e.range.start.line}:${e.newText}`).join() === "0:twice,5:twice" &&
      references.map((r) => `${r.uri === uri}:${r.range.start.line}`).join() === "true:0,true:5",
    () => JSON.stringify({ edits, references }),
  );
  for (const newName of ["case", "a b"]) {
    const refused = await lsp
      .request(
        "textDocument/rename",
        { textDocument: { uri }, position, newName },
        { timeoutMs: 60_000 },
      )
      .then(JSON.stringify, String);
    expect(
      `rename: \`${newName}\` is no name`,
      refused.includes(`${newName} is not a valid name`),
      () => refused,
    );
  }
}

await lsp.close();
await run.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
