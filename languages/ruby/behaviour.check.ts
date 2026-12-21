/**
 * Checks what the Ruby package promises beyond its examples: the library that is there, what
 * cannot work in a page and how it says so, deep recursion, the place of an error, hidden code,
 * and the editor's answers. Run by the `ruby-behaviour` check, under Node.js in the world the
 * sandbox frame gives a worker:
 *
 *   node languages/ruby/behaviour.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { startPackage } from "@paidia/core/conformance";
import type { Item } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

const pkg = await startPackage(dir, { variant: 0 });

interface Range {
  start: { line: number; character: number };
  end: { line: number; character: number };
}

let documents = 0;
const open = (text: string) =>
  pkg.open(text, { uri: `playground:///behaviour/doc${++documents}.rb` });

async function produce(output: string, text: string, more: Record<string, unknown> = {}) {
  const uri = open(text);
  const { status, items } = await pkg.produce(
    { output, textDocument: { uri }, trigger: output === "run" ? "run" : "demand", ...more },
    { timeoutMs: 120_000 },
  );
  const printed = (stream: string) =>
    items
      .filter((i: Item) => i.kind === "text/x-ansi")
      .map((i: Item) => i.data as { stream: string; text: string })
      .filter((d) => d.stream === stream)
      .map((d) => d.text)
      .join("");
  const diagnostics = items
    .filter((i: Item) => i.kind === "application/vnd.playground.diagnostics+json")
    .flatMap((i: Item) => i.data as { range: Range; message: string }[]);
  return { status, items, out: printed("stdout"), err: printed("stderr"), diagnostics };
}
const run = (text: string, more?: Record<string, unknown>) => produce("run", text, more);

/** The position of `|` in `text`, and the text without it. */
function marked(text: string) {
  const at = text.indexOf("|");
  const before = text.slice(0, at).split("\n");
  const position = { line: before.length - 1, character: (before.at(-1) ?? "").length };
  return { uri: open(text.slice(0, at) + text.slice(at + 1)), position };
}
async function complete(text: string) {
  const { uri, position } = marked(text);
  const found = (await pkg.request("textDocument/completion", {
    textDocument: { uri },
    position,
  })) as { label: string; detail?: string }[];
  return new Map(found.map((i) => [i.label, i.detail]));
}
async function hover(text: string) {
  const { uri, position } = marked(text);
  const found = (await pkg.request("textDocument/hover", { textDocument: { uri }, position })) as {
    contents: { value: string };
  } | null;
  return found?.contents.value;
}

const failures: string[] = [];
async function check(name: string, body: () => Promise<void>) {
  const started = performance.now();
  try {
    await body();
    console.log(`ok   ${name} (${Math.round(performance.now() - started)} ms)`);
  } catch (error) {
    failures.push(name);
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

await check("the libraries a program asks for load", async () => {
  const names =
    "abbrev base64 benchmark bigdecimal bigdecimal/util csv date delegate did_you_mean digest English " +
    "erb fiber find forwardable getoptlong json logger matrix monitor observer optparse ostruct pp " +
    "prettyprint prime prism pstore psych rbconfig securerandom set shellwords singleton stringio " +
    "strscan tempfile time tmpdir tsort uri weakref yaml";
  const { out, err } = await run(
    `%w[${names}].each do |name|\n  require name\nrescue LoadError => e\n  puts e.message\nend\nputs :done\n`,
  );
  assert.equal(err, "");
  assert.equal(out, "done\n");
});

await check("libraries that need more than Ruby work", async () => {
  const { out, err } = await run(
    [
      'require "json"; require "yaml"; require "csv"; require "date"; require "bigdecimal"',
      'require "prime"; require "matrix"; require "ostruct"; require "digest"',
      'puts JSON.parse(%({"a": [1, 2]})).to_yaml',
      'puts CSV.parse("a,b\\n1,2", headers: true).first["b"]',
      'puts Date.new(2026, 12, 25).strftime("%A"), BigDecimal("0.1") + BigDecimal("0.2") == BigDecimal("0.3")',
      "puts Prime.first(5).sum, Matrix[[1, 2], [3, 4]].determinant, OpenStruct.new(a: 1).a",
      'puts Digest::SHA256.hexdigest("")[0, 8]',
      'File.write("notes.txt", "a\\nb"); puts File.readlines("notes.txt").size',
      'puts "é".unicode_normalize(:nfd).size, "ÀÉ".downcase, "é".encode("ISO-8859-1").bytes',
      "",
    ].join("\n"),
  );
  assert.equal(err, "");
  assert.equal(out, "---\na:\n- 1\n- 2\n2\nFriday\ntrue\n28\n-2\n1\ne3b0c442\n2\n2\nàé\n233\n");
});

await check("a test case runs with minitest", async () => {
  const test = (sum: number) =>
    `require "minitest/autorun"\nclass SumTest < Minitest::Test\n  def test_sum = assert_equal(${sum}, [1, 2].sum)\nend\n`;
  const good = await run(test(3));
  assert.deepEqual([good.status, good.err], ["ok", ""]);
  assert.match(good.out, /1 runs, 1 assertions, 0 failures/);
  const bad = await run(test(4));
  assert.equal(bad.status, "error");
  assert.match(bad.out, /1 runs, 1 assertions, 1 failures/);
});

await check("what a page has not raises an exception that names it", async () => {
  for (const [code, message] of [
    ["Thread.new { 1 }", /NotImplementedError/],
    ['require "timeout"\nTimeout.timeout(1) { 1 }', /NotImplementedError/],
    ["Ractor.new { 1 }", /NotImplementedError|ThreadError/],
    ["fork { 1 }", /fork\(\) function is unimplemented on this machine \(NotImplementedError\)/],
    ['require "socket"', /cannot load such file -- socket \(LoadError\)/],
    ['"日本".encode("Shift_JIS")', /ConverterNotFoundError/],
  ] as const) {
    const { status, err } = await run(`${code}\n`);
    assert.equal(status, "error", code);
    assert.match(err, message);
  }
});

await check("an exception is at its place, with the columns Ruby knows", async () => {
  const { status, err, diagnostics } = await run('x = "é"\nputs 1; x.upcaze\n');
  assert.equal(status, "error");
  assert.match(err, /^main\.rb:2:in '<main>': undefined method 'upcaze'/);
  assert.match(err, /Did you mean\? {2}upcase/);
  assert.deepEqual(diagnostics[0]?.range, {
    start: { line: 1, character: 9 },
    end: { line: 1, character: 16 },
  });
  assert.match(diagnostics[0]?.message ?? "", /upcaze.*Did you mean/s);
  const inside = await run('require "json"\ndef f = JSON.parse("{")\nf\n');
  assert.equal(inside.diagnostics[0]?.range.start.line, 1);
});

await check("exit, abort and at_exit end a program as in a terminal", async () => {
  const done = await run("at_exit { puts :bye }\nputs :hi\nexit\n");
  assert.deepEqual([done.status, done.out], ["ok", "hi\nbye\n"]);
  const failed = await run('abort "no"\n');
  assert.deepEqual([failed.status, failed.err, failed.diagnostics], ["error", "no\n", []]);
});

await check("endless recursion is a SystemStackError a program can rescue", async () => {
  const { status, out } = await run(
    "def f(n) = f(n + 1)\nbegin\n  f(0)\nrescue SystemStackError => e\n  puts e.message\nend\n",
  );
  assert.deepEqual([status, out], ["ok", "stack level too deep\n"]);
});

await check("blocks nest deep; without end, the program ends with the reason", async () => {
  const visit = (stop: string) =>
    `def visit(n)\n  return n ${stop}\n  { a: 1 }.each { |k, v| [v].sort_by { |x| visit(n + 1); x } }\n  n\nend\nputs "start"\nvisit(0)\nputs "end"\n`;
  const deep = await run(visit("if n == 100"));
  assert.deepEqual([deep.status, deep.out, deep.err], ["ok", "start\nend\n", ""]);
  const endless = await run(visit("if false"));
  assert.equal(endless.status, "error");
  assert.equal(endless.out, "start\n");
  assert.match(endless.err, /stack level too deep/);
  assert.equal((await run("puts 1\n")).out, "1\n");
});

await check("hidden code shares the program's scope and not its line numbers", async () => {
  const text =
    "data = [1, 2]\ndef twice(x) = x * 2\np twice(data.sum), DATA.read, __LINE__\nraise 'no'\n__END__\nrest\n";
  const { out, err, diagnostics } = await run(text, { firstLine: 2 });
  assert.equal(out, '6\n"rest\\n"\n1\n');
  assert.equal(err, "main.rb:2:in '<main>': no (RuntimeError)\n");
  assert.equal(diagnostics[0]?.range.start.line, 3);
});

await check("output keeps its order and arrives while the program sleeps", async () => {
  const started = performance.now();
  const { items } = await run("$stderr.puts 1\nputs 2\n$stderr.puts 3\nsleep 0.3\nputs 4\n");
  assert.ok(performance.now() - started >= 300);
  assert.equal(items.map((i: Item) => (i.data as { text: string }).text).join(""), "1\n2\n3\n4\n");
});

const STACK = [
  "class Stack",
  "  include Enumerable",
  "  def initialize = @items = []",
  "  def push(x)",
  "    @items << x",
  "    self",
  "  end",
  "  def each(&b) = @items.each(&b)",
  "end",
  "",
].join("\n");

await check("Types are the signatures TypeProf infers", async () => {
  const { status, items } = await produce("types", `${STACK}Stack.new.push(1)\n`);
  assert.equal(status, "ok");
  assert.match(
    (items[0]?.data as { text: string } | undefined)?.text ?? "",
    /def push: \(Integer\) -> Stack/,
  );
});

await check(
  "Bytecode links its instructions to lines; the tree has the program's nodes",
  async () => {
    const bytecode = await produce("bytecode", "x = 1\nputs x\n");
    const data = bytecode.items[0]?.data as {
      text: string;
      mappings: { from: Range; to: Range }[];
    };
    assert.match(data.text, /mid:puts/);
    assert.deepEqual([...new Set(data.mappings.map((m) => m.to.start.line))], [0, 1]);
    const tree = await produce("tree", "x = 1\nputs x\n");
    assert.match(JSON.stringify(tree.items[0]?.data), /"LocalVariableWrite x".*"Call puts"/);
    for (const output of ["types", "bytecode", "tree"]) {
      const broken = await produce(output, "x = = 1\n");
      assert.equal(broken.status, "error");
      assert.ok(broken.diagnostics.length > 0);
    }
  },
);

await check("completion knows the program's classes, Ruby's and the names in scope", async () => {
  const own = await complete(`${STACK}s = Stack.new\ns.|\nputs s`);
  assert.equal(own.get("push"), "Stack#push : (untyped) -> Stack");
  assert.ok(own.has("map"));
  assert.ok((await complete("[1, 2].first.ti|")).has("times"));
  // Before the block is closed, and after a character of two UTF-16 units.
  assert.ok((await complete('%w[a b].each { "𝔸"; it.up|')).has("upcase"));
  const names = await complete("def total(prices)\n  pr|\nend\n");
  assert.ok(names.has("prices") && names.has("print") && !names.has("Prism"));
  assert.ok((await complete("St|")).has("Struct"));
  assert.ok((await complete('require "js|')).has("json"));
});

await check("hover gives signatures, documentation and types", async () => {
  // A literal's class, an alias under its own name, and each with Ruby's documentation.
  for (const [text, signature, documentation] of [
    ["[3, 1].sort|_by { |n| -n }", "Array#sort_by: ", /With a block given/],
    ["%w[a b].ma|p(&:upcase)", "Array#map: ", /With a block given/],
    [
      "{ a: 1 }.transf|orm_values(&:to_s)",
      "Hash[:a, Integer]#transform_values: ",
      /With a block given/,
    ],
    [":a.to_pr|oc", "Symbol#to_proc: ", /Proc/],
  ] as const) {
    const shown = (await hover(text)) ?? "";
    assert.ok(shown.includes(signature), `${text}: ${shown}`);
    assert.match(shown.split("```").at(-1) ?? "", documentation, text);
  }
  assert.match((await hover("puts Math.sq|rt(4)")) ?? "", /Math\.sqrt: .*Float.*square/s);
  assert.match((await hover('count = "a b".split.size\nputs cou|nt')) ?? "", /count: Integer/);
  assert.match(
    (await hover(`${STACK}Stack.new.pu|sh(1)`)) ?? "",
    /Stack#push: \(Integer\) -> Stack/,
  );
  assert.equal(await hover("if tr|ue then 1 end"), undefined);
});

await pkg.close();
if (failures.length > 0) {
  console.log(`${failures.length} failed`);
  process.exit(1);
}
