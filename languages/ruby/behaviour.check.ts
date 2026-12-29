/**
 * Checks what the Ruby package promises beyond its examples: the library that is there, what
 * cannot work in a page and how it says so, deep recursion, fibers, the place of an error, hidden
 * code, the steps of a run, and the editor's answers. Run by the `ruby-behaviour` check, under Node.js in the world
 * the sandbox frame gives a worker:
 *
 *   node languages/ruby/behaviour.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { type ProduceOptions, startPackage } from "@paidia/core/conformance";
import type { Item } from "@paidia/protocol";
import { lateLines } from "../late-lines.check.ts";
import { cellsOf, stepText, traceOf } from "../trace.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

const pkg = await startPackage(dir, { variant: 0 });

interface Range {
  start: { line: number; character: number };
  end: { line: number; character: number };
}

type Tail<T> = T extends [unknown, ...infer Rest] ? Rest : never;

let documents = 0;
const open = (text: string) =>
  pkg.open(text, { uri: `playground:///behaviour/doc${++documents}.rb` });

async function produce(
  output: string,
  text: string,
  { firstLine = 0, ...more }: Record<string, unknown> & { firstLine?: number } = {},
  told: ProduceOptions = {},
) {
  const uri = open(text);
  const { status, items } = await pkg.produce(
    {
      output,
      textDocument: { uri, text, firstLine },
      trigger: output === "run" ? "run" : "demand",
      ...more,
    },
    { timeoutMs: 120_000, ...told },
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
const run = (...[text, more, told]: Tail<Parameters<typeof produce>>) =>
  produce("run", text, more, told);

/** The position of `mark` in `text`, and the text without it. */
function marked(text: string, mark = "|") {
  const at = text.indexOf(mark);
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
async function hover(text: string, mark?: string) {
  const { uri, position } = marked(text, mark);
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
  // Minitest would ask the program `diff` for values this long.
  const long = await run(
    'require "minitest/autorun"\nclass LongTest < Minitest::Test\n  def test_long = assert_equal((2..21).to_a, (1..20).to_a)\nend\n',
  );
  assert.match(long.out, /Expected: \[2, 3, .*, 21\]\n +Actual: \[1, 2, .*, 20\]\n/);
  assert.match(long.out, /1 failures, 0 errors/);
});

await check("what a page has not raises an exception that names it", async () => {
  for (const [code, message] of [
    ["Thread.new { 1 }", /NotImplementedError/],
    ['require "timeout"\nTimeout.timeout(1) { 1 }', /NotImplementedError/],
    ["Ractor.new { 1 }", /NotImplementedError|ThreadError/],
    ["Process.fork", /fork\(\) function is unimplemented on this machine \(NotImplementedError\)/],
    [
      'require "socket"',
      /cannot load such file -- socket \(LoadError\)\nThis playground has Ruby's standard library, as far/,
    ],
    ['"日本".encode("Shift_JIS")', /ConverterNotFoundError/],
  ] as const) {
    const { status, err } = await run(`${code}\n`);
    assert.equal(status, "error", code);
    assert.match(err, message);
  }
  // The editor names the library too, also one that its own server claims to have (`open3`), and none that
  // Ruby has: `json` has a file, and `set` none.
  const names = ["set", "json", "socket", "open3"];
  const marked = await pkg.diagnostics(open(names.map((name) => `require "${name}"\n`).join("")));
  assert.deepEqual(
    marked.map(({ message }) => message.split("\n")[0]),
    ["cannot load such file -- socket", "cannot load such file -- open3"],
  );
  // For an answer, even `nil`, a program would draw its own conclusion.
  const { out } = await run(
    [
      '[-> { system("false") }, -> { `ls` }, -> { spawn("ls") }, -> { exec("ls") }, -> { fork { 1 } },',
      ' -> { IO.popen("ls") }, -> { Kernel.system("ls") }, -> { Process.spawn("ls") }].each do |call|',
      "  call.call",
      "  puts :answered",
      "rescue NotImplementedError => e",
      '  puts "#{e.backtrace.first[/^main.rb:\\d/]} #{e.message}"',
      "end",
      "",
    ].join("\n"),
  );
  const refusal = (line: number) => `main.rb:${line} this playground has no other programs\n`;
  assert.equal(out, refusal(1).repeat(5) + refusal(2).repeat(3));
  const kill = await run(
    'trap("USR1") { puts :got }\nProcess.kill(:USR1, $$)\nProcess.kill(:KILL, $$)\nputs 1\n',
  );
  assert.deepEqual([kill.status, kill.out], ["error", "got\n"]);
  const unsent = "this playground cannot send signal KILL to process";
  assert.match(kill.err, new RegExp(`^main\\.rb:3:in 'Process\\.kill': ${unsent} \\d+ \\(NotImpl`));
  assert.match((await run("Process.kill(:TERM, 7)\n")).err, /cannot send signal TERM to process 7/);
  const zone = await run('2.times { ENV["TZ"] = "Asia/Tokyo" }\nputs Time.at(0).hour\n');
  assert.equal(zone.out, "0\n");
  assert.match(zone.err, /^main\.rb: TZ has no effect: .* only UTC and fixed offsets.*\n$/);
  assert.equal((await run('ENV["TZ"] = "UTC"\nputs Time.at(0).zone\n')).err, "");
  assert.match((await run('ENV.update("TZ" => "Asia/Tokyo")\n')).err, /TZ has no effect/);
});

await check("files have times, rights and locks", async () => {
  const { out, err } = await run(
    [
      'require "tempfile"; require "tmpdir"; require "pstore"; require "fileutils"',
      'puts Tempfile.create("a") { |f| f.write("hi"); f.flush; File.read(f.path) }',
      'puts Dir.mktmpdir { |d| File.write("#{d}/b", ""); Dir.children(d) }',
      'store = PStore.new("s.pstore"); store.transaction { store[:a] = 1 }',
      "puts store.transaction(true) { store[:a] }",
      'File.write("w", "1"); puts File.writable?("w"), (Time.now - File.mtime("w")).abs < 60',
      'FileUtils.touch("w", mtime: Time.at(1000)); puts File.mtime("w").to_i',
      'File.write("w", "2", mode: "a"); puts File.read("w"), File.mtime("w").to_i > 1000',
      'Dir.mkdir("d"); puts((Dir.mkdir("d") rescue $!.class))',
      'File.link("w", "h"); File.write("h", "3"); puts File.read("w"), File.stat("w").nlink',
      'puts((File.link("w", "h") rescue $!.class))',
      "",
    ].join("\n"),
  );
  assert.equal(err, "");
  assert.equal(out, "hi\nb\n1\ntrue\ntrue\n1000\n12\ntrue\nErrno::EEXIST\n3\n2\nErrno::EEXIST\n");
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
  // Nor does the reader see frames of this package's own files: only what the program itself prints.
  const port = await run('ENV["PORT"] = 3000\n');
  assert.match(port.err, /^main\.rb:1:in .*no implicit conversion of Integer/);
  const own = "/playground/run.rb:12: mine\n";
  const full = await run(
    [
      `puts "${own.trim()}"; $stderr.puts "${own.trim()}"`,
      "held = []",
      "[50_000_000, 1_000_000].each do |size|",
      "  loop { held << String.new(capacity: size) }",
      "rescue NoMemoryError",
      "  next",
      "end",
      "loop { held << String.new(capacity: 50_000) }",
      "",
    ].join("\n"),
  );
  assert.equal(full.out, own);
  assert.match(
    full.err.slice(own.length),
    // Without memory for the words, Ruby gives the name alone.
    /^main\.rb: (?:failed to allocate memory \()?NoMemoryError\)?\n/,
  );
  assert.equal(full.err.split("/playground/").length, 2);
  // Frames of an enumerator have no file.
  const next = await run('e = Enumerator.new { |y| y << 1; raise "no" }\ne.next\ne.next\n');
  assert.match(next.err, /^main\.rb:1:in 'block in <main>': no \(RuntimeError\)/);
  assert.equal(next.diagnostics[0]?.range.start.line, 0);
});

await check("a syntax error is at its place, in a long line too", async () => {
  const long = `${"a = 1; ".repeat(20)}`;
  const { status, err, diagnostics } = await run(`${long}x = = 1\n`);
  assert.equal(status, "error");
  assert.match(err, /^main\.rb: main\.rb:1: syntax errors found \(SyntaxError\)/);
  assert.deepEqual(diagnostics[0]?.range.start, { line: 0, character: long.length + 2 });
  // After a setup in which `x` is a variable, `x /2` is a division.
  const after = await run("x = 4\nputs x /2\ny = = 1\n", { firstLine: 1 });
  assert.match(after.err, /^main\.rb: main\.rb:2: syntax errors found/);
  assert.doesNotMatch(after.err, /playground/);
  assert.deepEqual(after.diagnostics[0]?.range.start, { line: 2, character: 2 });
});

await check("exit, abort and at_exit end a program as in a terminal", async () => {
  const done = await run("at_exit { puts :bye }\nputs :hi\nexit\n");
  assert.deepEqual([done.status, done.out], ["ok", "hi\nbye\n"]);
  const failed = await run('abort "no"\n');
  assert.deepEqual([failed.status, failed.err, failed.diagnostics], ["error", "no\n", []]);
  for (const [code, status] of [
    ["exit 3", 3],
    ["exit! 3", 3],
    ["exit false", 1],
    ["exit(-1)", 255],
  ] as const) {
    const left = await run(`puts 1\n${code}\n`);
    assert.deepEqual(
      [left.status, left.out, left.err],
      ["error", "1\n", `The program ended with exit status ${status}.\n`],
      code,
    );
  }
  const raised = await run('raise "boom"\n');
  assert.equal(raised.err, "main.rb:1:in '<main>': boom (RuntimeError)\n");
  const unread = await run("def\n");
  assert.equal(unread.status, "error");
  assert.doesNotMatch(unread.err, /exit status/);
  const signal = await run("begin\n  raise Interrupt\nensure\n  puts :last\nend\n");
  assert.deepEqual([signal.status, signal.out], ["error", "last\n"]);
  assert.equal(signal.err, "main.rb:2:in '<main>': Interrupt (Interrupt)\n");
  // The module stops for the signal under another error. A program can print the same line.
  const under = await run('at_exit { [3, 1].sort_by { -_1 }; raise "boom" }\nraise Interrupt\n');
  assert.equal(under.status, "error");
  const reason = /termination signal: \w+\nmain\.rb: Ruby stopped: by this signal, or .*stack/;
  assert.match(under.err, /boom \(RuntimeError\)/);
  assert.match(under.err, reason);
  const copied = await run(
    '$stderr.puts "Program received termination signal: x"\ndef f(n) = [n].map { |x| f(x + 1) }\nf(0)\n',
  );
  assert.match(copied.err, reason);
});

await check("what a fiber that waits holds stays, whatever its enumerator collects", async () => {
  const { err, out } = await run(
    [
      'def gen = Enumerator.new { |y| 1.step { |n| y << n; GC.start; Array.new(1000) { "junk" * 3 } } }',
      "g = gen; p %w[a b].map { |s| s + g.next.to_s }",
      "g = gen; p [1, 2, 3, 4].select { g.next.even? }",
      'g = gen; p ["a", "b"].sum("") { |s| s + g.next.to_s }',
      'g = gen; p [:a, :b].to_h { |k| [k, "v#{g.next}"] }',
      'g = gen; p({ a: "x", b: "y" }.transform_values { |v| v + g.next.to_s })',
      'g = gen; p "a b".gsub(/\\w/) { |s| s + g.next.to_s }',
      "p [:a, :b].zip(gen)",
      "p [:a, :b].lazy.zip(gen).to_a",
      '300.times { (1..50).zip("a".."zz").last == [50, "ax"] or raise "zip" }',
      "primes = Enumerator.new do |y|",
      "  2.step { |n| y << n if (2..Integer.sqrt(n)).none? { n % _1 == 0 } }",
      "end",
      "p (1..300).to_a.map { primes.next }.sum",
      "",
    ].join("\n"),
  );
  assert.equal(err, "");
  assert.deepEqual(out.split("\n"), [
    '["a1", "b2"]',
    "[2, 4]",
    '"a1b2"',
    '{a: "v1", b: "v2"}',
    '{a: "x1", b: "y2"}',
    '"a1 b2"',
    "[[:a, 1], [:b, 2]]",
    "[[:a, 1], [:b, 2]]",
    "271061",
    "",
  ]);
});

await check("enumerators that a program drops give their memory back", async () => {
  const { err, out } = await run(
    "4000.times { [1, 2].each.next }\ne = [1, 2].each\n4000.times { loop { e.next }; e.rewind }\np :ok\n",
  );
  assert.deepEqual([err, out], ["", ":ok\n"]);
});

await check("a fault of Ruby itself ends the run and says so", async () => {
  // Ruby does not check the bytecode it is given.
  const { status, err } = await run(
    [
      'code = RubyVM::InstructionSequence.compile("puts 1").to_binary',
      'code[48, 4] = "\\x7f".b * 4',
      "RubyVM::InstructionSequence.load_from_binary(code).eval",
      "",
    ].join("\n"),
  );
  assert.deepEqual([status, err.startsWith("main.rb: Ruby stopped: ")], ["error", true]);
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
  assert.match(endless.err, /^main\.rb: stack level too deep/);
  assert.equal((await run("puts 1\n")).out, "1\n");
});

await check("hidden code shares the program's scope and not its line numbers", async () => {
  const text =
    "data = [1, 2]\ndef twice(x) = x * 2\np twice(data.sum), DATA.read, __LINE__\nraise 'no'\n__END__\nrest\n";
  const { out, err, diagnostics } = await run(text, { firstLine: 2 });
  assert.equal(out, '6\n"rest\\n"\n1\n');
  assert.equal(err, "main.rb:2:in '<main>': no (RuntimeError)\n");
  assert.equal(diagnostics[0]?.range.start.line, 3);
  const frames = await run(
    "def f = raise('no')\ndef g = caller\np g, caller, caller_locations(0).size\nf\n",
    { firstLine: 1 },
  );
  assert.equal(frames.out, "[\"main.rb:2:in '<main>'\"]\n[]\n1\n");
  assert.doesNotMatch(frames.err, /playground/);
});

await check("output keeps its order and arrives while the program goes on", async () => {
  let seen = "";
  const at = new Map<string, number>();
  const { items } = await run(
    "$stderr.puts 1\nputs 2\n$stderr.puts 3\nsleep 0.5\nputs 4\n",
    {},
    {
      onItems: (batch) => {
        for (const item of batch) {
          seen += (item.data as { text: string }).text;
          at.set(seen, performance.now());
        }
      },
    },
  );
  assert.equal(items.map((i: Item) => (i.data as { text: string }).text).join(""), "1\n2\n3\n4\n");
  assert.equal(seen, "1\n2\n3\n4\n");
  const waited = (at.get(seen) ?? 0) - (at.get("1\n2\n3\n") ?? Number.POSITIVE_INFINITY);
  assert.ok(waited > 400, `3 came ${Math.round(waited)} ms before 4`);
  // No sleep, and no end: what it wrote at first is there.
  let printed = "";
  const endless = produce(
    "run",
    'puts "a"\nputs "b"\n3.times { puts _1 }\nloop {}\n',
    {},
    {
      timeoutMs: 10_000,
      onItems: (batch) => {
        for (const item of batch) printed += (item.data as { text: string }).text;
      },
    },
  );
  await assert.rejects(endless);
  assert.equal(printed, "a\nb\n0\n1\n2\n");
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

await check(
  "Types are the signatures TypeProf infers; runs are answered while they load",
  async () => {
    // The first loads the types; the second waits for them too.
    const steps: string[] = [];
    let loading = true;
    const both = Promise.all([
      produce("types", `${STACK}Stack.new.push(1)\n`, {}, { onStep: (step) => steps.push(step) }),
      produce("types", "puts 1\n"),
    ]).finally(() => {
      loading = false;
    });
    for (let runs = 0; runs < 6; runs++) assert.equal((await run("puts 2\n")).out, "2\n");
    assert.ok(loading, "six runs waited for all the types");
    const [stack, none] = await both;
    const text = ({ items }: typeof stack) =>
      (items[0]?.data as { text: string } | undefined)?.text ?? "";
    assert.deepEqual([stack.status, none.status], ["ok", "ok"]);
    assert.match(text(stack), /def push: \(Integer\) -> Stack/);
    assert.match(text(none), /^# The program defines no class/);
    assert.deepEqual(steps, ["loading the types"]);
  },
);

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
    // The reader's lines are counted from the first one shown, as a run counts them.
    const hidden = await produce("bytecode", "a = 1\nb = 2\nputs b\n", { firstLine: 2 });
    const shifted = hidden.items[0]?.data as typeof data;
    assert.match(shifted.text, /^\d{4} putself +\( {3}1\)\[Li\]$/m);
    assert.equal(shifted.mappings.at(-1)?.to.start.line, 2);
    const tree = await produce("tree", "x = 1\nputs x\n");
    assert.match(JSON.stringify(tree.items[0]?.data), /"LocalVariableWrite x".*"Call puts"/);
    const sum = await produce("tree", `puts ${Array(300).fill("1").join(" + ")}\n`);
    assert.equal(sum.status, "ok");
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
  // What a call can reach, and nothing this package loads for itself.
  const list = await complete("[1, 2].|");
  assert.ok(list.has("first"));
  for (const name of ["puts", "system", "to_json"]) assert.ok(!list.has(name), name);
  assert.ok((await complete('require "json"\n[1, 2].to_|')).has("to_json"));
  for (const text of ["RB|", "Play|"]) assert.equal((await complete(text)).size, 0, text);
  const stack = `${STACK}Point = Struct.new(:left, :top)\n`;
  assert.ok((await complete(`${stack}St|`)).has("Stack"));
  assert.ok((await complete(STACK.replace("@items << x", "@it|"))).has("@items"));
  assert.ok((await complete(`${stack}here = Point.new(1, 2)\nhere.|`)).has("left"));
  const hidden = "class A\n  def x = 1\n  private def y = 2\nend\nA.new.|";
  const members = await complete(hidden);
  assert.ok(members.has("x") && !members.has("y"));
});

await check("a hover while the types load says so", async () => {
  const fresh = await startPackage(dir, { variant: 0 });
  const uri = fresh.open("if 1\n  puts 1\nend\n", { uri: "playground:///behaviour/hover.rb" });
  const shown = async (line: number, character: number) => {
    const position = { line, character };
    const found = await fresh.request("textDocument/hover", { textDocument: { uri }, position });
    return (found as { contents: { value: string } } | null)?.contents.value;
  };
  const first = await shown(1, 3);
  assert.match(first ?? "", /^`puts`: the types are loading/);
  // A keyword has no answer to wait for.
  assert.equal(await shown(0, 1), undefined);
  let last = first;
  while (last === first) last = await shown(1, 3);
  assert.match(last ?? "", /#puts: /);
  await fresh.close();
});

await check("hover gives signatures, documentation and types", async () => {
  // A literal's class, an alias under its own name, and each with Ruby's documentation.
  for (const [text, signature, documentation] of [
    ["[3, 1].sort|_by { |n| -n }", "Array#sort_by: ", /With a block given/],
    ["%w[a b].ma|p(&:upcase)", "Array#map: ", /With a block given/],
    ["{ a: 1 }.transf|orm_values(&:to_s)", "Hash#transform_values: ", /With a block given/],
    [":a.to_pr|oc", "Symbol#to_proc: ", /Proc/],
  ] as const) {
    const shown = (await hover(text)) ?? "";
    assert.ok(shown.includes(signature), `${text}: ${shown}`);
    assert.match(shown.split("```").at(-1) ?? "", documentation, text);
  }
  // A class or a module of Ruby, also where the text opens it again, does not parse, or makes one from it.
  for (const [text, name, documentation] of [
    ["Stru|ct.new(:a)", "Struct", /create simple classes/],
    ["Pair = Stru|ct.new(:a)", "Struct", /create simple classes/],
    ["Stru|ct.new(:a)\nif (", "Struct", /create simple classes/],
    ["class Str|ing\n  def twice = self * 2\nend", "String", /sequence of bytes/],
    ["Compa|rable", "Comparable", /may be ordered/],
    ["File::St|at", "File::Stat", /file/],
  ] as const) {
    const shown = (await hover(text)) ?? "";
    assert.ok(shown.includes(`: singleton(${name})`), `${text}: ${shown}`);
    assert.match(shown.split("```").at(-1) ?? "", documentation, text);
  }
  // One of the text's own by the same name has nothing of Ruby's.
  assert.equal(
    await hover("module M\n  class Set\n  end\nend\nM::S|et.new"),
    "```ruby\nSet: singleton(M::Set)\n```",
  );
  assert.match((await hover("puts Math.sq|rt(4)")) ?? "", /Math\.sqrt: .*Float.*square/s);
  assert.match((await hover('count = "a b".split.size\nputs cou|nt')) ?? "", /count: Integer/);
  assert.match(
    (await hover(`${STACK}Stack.new.pu|sh(1)`)) ?? "",
    /Stack#push: \(Integer\) -> Stack/,
  );
  assert.equal(await hover("if tr|ue then 1 end"), undefined);
  assert.doesNotMatch((await hover('req|uire "json"')) ?? "", /RubyGems/);
  // A definition has its own signature, a block's parameter its value's type.
  assert.match((await hover('def ba|rk = "w"\nbark')) ?? "", /bark: -> String/);
  assert.match((await hover("[1, 2].each do |^i|\n  puts i\nend", "^")) ?? "", /i: Integer/);
});

await check("a definition is where the program makes the name", async () => {
  /** The place that the name at the mark leads to, as `line:character`. */
  const leads = async (text: string, mark?: string) => {
    const { uri, position } = marked(text, mark);
    const found = await pkg.request("textDocument/definition", { textDocument: { uri }, position });
    return (found as { range: { start: { line: number; character: number } } }[]).map(
      ({ range: { start } }) => `${start.line}:${start.character}`,
    );
  };
  const text = 'class Cup\n  def fill(n) = "🍵" * n\nend\ncup = Cup.new\n';
  assert.deepEqual(await leads(`${text}cup.fi|ll(2)`), ["1:6"]);
  assert.deepEqual(await leads(`${text}cu|p.fill(2)`), ["3:0"]);
  assert.deepEqual(await leads(`${text}C|up.new`), ["0:6"]);
  assert.deepEqual(await leads("n = 1\n[[2, 3]].each { |m, n| p ^n }", "^"), ["1:20"]);
  assert.deepEqual(await leads('"a".up|case'), []);
});

await check(
  "a step for each statement, with what it changed: blocks, closures, errors",
  async () => {
    const text = `class Stack
  LIMIT = 3 # shown
  attr_reader :items
  def initialize = @items = []
  def push(item)
    @items << item
    self
  end
end
stack = Stack.new
stack.push(1).push("é")
[1, 2].each do |n|
  twice = n * 2
end
squares = [1, 2].map { |n| n * n }
def counter
  count = 0
  -> { count += 1 }
end
tick = counter
tick.()
fact = lambda do |n|
  n > 1 ? n * fact.(n - 1) : 1
end
fact.(2)
last = nil
hash = {
  size: gets.to_i,
}
raise "no" if hash
`;
    const { status, items } = await produce("steps", `hidden = 1\n${text}`, {
      firstLine: 1,
      stdin: "3\n",
    });
    assert.equal(status, "error");
    const { steps } = traceOf(items);
    // For the drawing: how many values each holds, and `null` where they have no numbers.
    const holding = steps
      .slice(-1)
      .flatMap(cellsOf)
      .filter(({ count }) => count !== undefined);
    assert.deepEqual(holding, [
      { name: "stack", value: '#<Stack @items=[1, "é"]>', count: 1, first: null },
      { name: "squares", value: "[1, 4]", count: 2 },
      { name: "hash", value: "{size: 3}", count: 1, first: null },
    ]);
    assert.deepEqual(steps.map(stepText), [
      "LIMIT = 3 | Stack::LIMIT: 3, new",
      "stack = Stack.new | self: #<Stack>, new",
      "def initialize = @items = [] | self: #<Stack @items=[]>, was #<Stack>",
      "stack = Stack.new | stack: #<Stack @items=[]>, new",
      'stack.push(1).push("é") | self: #<Stack @items=[]> (same as stack), new | item: 1, new',
      "@items << item | stack: #<Stack @items=[1]>, was #<Stack @items=[]> | self: #<Stack @items=[1]> (same as stack), was #<Stack @items=[]>",
      "self | returns: #<Stack @items=[1]> (same as stack), new",
      'stack.push(1).push("é") | self: #<Stack @items=[1]> (same as stack), new | item: "é", new',
      '@items << item | stack: #<Stack @items=[1, "é"]>, was #<Stack @items=[1]> | self: #<Stack @items=[1, "é"]> (same as stack), was #<Stack @items=[1]>',
      'self | returns: #<Stack @items=[1, "é"]> (same as stack), new',
      "[1, 2].each do |n| | n: 1, new",
      "twice = n * 2 | twice: 2, new",
      "[1, 2].each do |n| | n: 2, was 1",
      "twice = n * 2 | twice: 4, new",
      "squares = [1, 2].map { |n| n * n } | squares: [1, 4], new",
      "tick = counter",
      "count = 0 | count: 0, new",
      "-> { count += 1 } | returns: lambda, new",
      "tick = counter | tick: lambda, new",
      "tick.() | count: 0, new",
      "-> { count += 1 } | count: 1, was 0 | returns: 1, new",
      "fact = lambda do |n| | fact: lambda, new",
      "fact.(2) | n: 2, new",
      "n > 1 ? n * fact.(n - 1) : 1 | n: 1, new",
      "n > 1 ? n * fact.(n - 1) : 1 | returns: 1, new",
      "n > 1 ? n * fact.(n - 1) : 1 | returns: 2, new",
      "last = nil | last: nil, new",
      "hash = { … | hash: {size: 3}, new",
      `raise "no" if hash | main.rb:30:in '<main>': no (RuntimeError)\n`,
    ]);
  },
);

await check("a program without an end has a thousand steps, and more", async () => {
  const { status, items } = await produce("steps", "n = 0\nloop do\n  n += 1\nend\n");
  const { steps, more } = traceOf(items);
  assert.deepEqual([status, steps.length, more], ["ok", 1000, true]);
});

await check("one that printed much and then computes shows each line as it prints it", async () => {
  const text = [
    "600.times { puts _1 }",
    "start = Time.now",
    "nil while Time.now - start < 0.5",
    'puts "step"',
    'puts "loss"',
    "loop {}",
  ].join("\n");
  assert.equal(await lateLines(pkg, text, 600), "step loss");
});

await pkg.close();
if (failures.length > 0) {
  console.log(`${failures.length} failed`);
  process.exit(1);
}
