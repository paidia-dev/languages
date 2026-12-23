/**
 * Checks what a Zig program may do in the playground, how one that fails says where (the patches of
 * modules/languages/_zig), the verdicts of tests, the other outputs, hidden code and files beside the
 * reader's, programs that run at once and one after the other, and the editor. Run by the
 * `zig-behaviour` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/zig/behaviour.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { hoverText, type Produced, type RunOptions, startPackage } from "@paidia/core/conformance";
import { composeDocument } from "@paidia/core/data";
import type { ContextFile, Item } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

const pkg = await startPackage(dir);

type Given = {
  stdin?: string;
  argv?: string[];
  setup?: string;
  tests?: string;
  files?: Record<string, string>;
};
let documents = 0;

async function produce(
  output: string,
  code: string,
  { setup = "", tests, files = {}, ...given }: Given = {},
  options: RunOptions = { timeoutMs: 120_000 },
): Promise<Produced> {
  const { text, firstLine, codeStart } = composeDocument(
    { setup, prelude: "", code },
    pkg.manifest,
  );
  const uri = pkg.open(text, {
    uri: `playground:///check${documents++}/main.zig`,
    context: {
      firstLine,
      codeStart,
      afterLength: 0,
      files: Object.entries(files).map(([name, text]) => ({ name, text })),
    },
  });
  const trigger = ["run", "check"].includes(output) ? "run" : "change";
  const context: ContextFile[] = [
    ...(tests === undefined ? [] : [{ name: "tests.zig", text: tests, role: "tests" as const }]),
  ];
  try {
    return await pkg.produce(
      { output, textDocument: { uri }, trigger, firstLine, context, ...given },
      options,
    );
  } finally {
    pkg.notify("textDocument/didClose", { textDocument: { uri } });
  }
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: the escape of a colour
const plain = (text: string) => text.replace(/\x1b\[[\d;]*m/g, "");

/** What a run wrote, on both streams, without colours, and the lines its items name, from 1. */
function shown({ status, items }: Produced) {
  const text = { stdout: "", stderr: "" };
  const lines: number[] = [];
  for (const { kind, data, source } of items) {
    if (kind !== "text/x-ansi") continue;
    const { stream, text: said } = data as { stream: "stdout" | "stderr"; text: string };
    text[stream] += plain(said);
    const range = source as { start: { line: number } } | undefined;
    if (range) lines.push(range.start.line + 1);
  }
  return { status, out: text.stdout, err: text.stderr, lines };
}

const STD = 'const std = @import("std");\n';
/** A program whose \`main\` has \`body\` from line 3 on, after \`before\`. */
const main = (body: string, before = "") =>
  `${STD}pub fn main(init: std.process.Init) !void {\n    _ = init;\n${body}\n}\n${before}`;
const run = async (text: string, given?: Given, options?: RunOptions) =>
  shown(await produce("run", text, given, options));

/** A run that ends with an error: why it ended, and the lines it names. */
const fails = async (text: string, why: RegExp, lines?: number[], given?: Given) => {
  const ran = await run(text, given);
  assert.equal(ran.status, "error", ran.err);
  assert.match(ran.err, why);
  if (lines) assert.deepEqual(ran.lines, lines, ran.err);
};

/** The verdicts of a run of tests, and what it wrote beside. */
async function verdicts(text: string, given?: Given) {
  const made = await produce("check", text, given);
  const last = new Map<string, Item>();
  for (const item of made.items) if (item.id !== undefined) last.set(item.id, item);
  const [first] = [...last.values()].filter((item) => item.kind.includes("verdicts"));
  const found = (first?.data ?? []) as { name: string; ok: boolean; message?: string }[];
  return { ...shown(made), found };
}

const checks: [name: string, check: () => Promise<void>][] = [
  [
    "input text and arguments reach the program, and both streams the page",
    async () => {
      const text = `${STD}pub fn main(init: std.process.Init) !void {
    var buffer: [64]u8 = undefined;
    var stdin = std.Io.File.stdin().reader(init.io, &buffer);
    const args = try init.minimal.args.toSlice(init.arena.allocator());
    var stdout = std.Io.File.stdout().writer(init.io, &.{});
    while (try stdin.interface.takeDelimiter('\\n')) |line| try stdout.interface.print("<{s}>", .{line});
    try stdout.interface.print("{d} {s}\\n", .{ args.len, args[2] });
    std.debug.print("é\\n", .{});
}\n`;
      const ran = await run(text, { stdin: "a\nb c", argv: ["one", "two words"] });
      assert.deepEqual(ran, { status: "ok", out: "<a><b c>3 two words\n", err: "é\n", lines: [] });
    },
  ],
  [
    "a program without an input text asks the reader for each line",
    async () => {
      const asking = await startPackage(dir, {
        roles: ["outputs"],
        variant: 0,
        features: { input: ["2", "3"] },
      });
      const uri = asking.open(
        `${STD}pub fn main(init: std.process.Init) !void {
    var buffer: [64]u8 = undefined;
    var stdin = std.Io.File.stdin().reader(init.io, &buffer);
    var sum: u32 = 0;
    std.debug.print("Numbers? ", .{});
    while (try stdin.interface.takeDelimiter('\\n')) |line| sum += try std.fmt.parseInt(u32, line, 10);
    std.debug.print("{d}\\n", .{sum});
}\n`,
        { uri: "playground:///asks/main.zig" },
      );
      const ran = await asking.produce({ output: "run", textDocument: { uri }, trigger: "run" });
      await asking.close();
      assert.deepEqual(shown(ran), { status: "ok", out: "", err: "Numbers? 5\n", lines: [] });
    },
  ],
  [
    "a panic says why and where, with the calls that led there",
    async () => {
      const inner =
        "fn next(n: u8) u8 {\n    return n + 1;\n}\nfn at(list: []const u8, i: usize) u8 {\n    return list[i];\n}";
      await fails(
        main(
          '    std.debug.print("before\\n", .{});\n    var n: u8 = 254;\n    while (true) n = next(n);',
          inner,
        ),
        /^before\n(?:thread \d+ )?panic: integer overflow\nmain\.zig:9:14: in main\.next\n {4}return n \+ 1;\n {13}\^\nmain\.zig:6:\d+: in main\.main\n/,
        [9],
      );
      await fails(
        main('    std.debug.print("{d}", .{at("abc", 3)});', inner),
        /index out of bounds: index 3, len 3\n.*in main\.at\n/,
        [10],
      );
      const wrong: [body: string, why: RegExp][] = [
        [
          '    const T = union(enum) { a: u8, b: u8 };\n    var t: T = .{ .a = 1 };\n    _ = &t;\n    std.debug.print("{d}", .{t.b});',
          /access of union field 'b' while field 'a' is active/,
        ],
        [
          '    var x: ?u8 = null;\n    _ = &x;\n    std.debug.print("{d}", .{x.?});',
          /attempt to use null value/,
        ],
        [
          '    var d: u32 = 0;\n    _ = &d;\n    std.debug.print("{d}", .{7 / d});',
          /division by zero/,
        ],
        [
          '    var x: i32 = -1;\n    _ = &x;\n    std.debug.print("{d}", .{@as(u8, @intCast(x))});',
          /integer/,
        ],
        ["    unreachable;", /reached unreachable code/],
        ['    @panic("mine");', /panic: mine/],
      ];
      for (const [body, why] of wrong)
        await fails(main(body), why, [2 + body.split("\n").length + 1]);
    },
  ],
  [
    "an error that leaves main shows its way, and only its own",
    async () => {
      const text = `${STD}fn low(n: u8) !u8 {
    if (n > 1) return error.TooMuch;
    return n;
}
fn high(n: u8) !u8 {
    return try low(n) + 1;
}
fn caught() void {
    _ = low(9) catch return;
}
pub fn main() !void {
    caught();
    _ = low(8) catch 0;
    std.debug.print("{d}\\n", .{try high(1)});
    std.debug.print("{d}\\n", .{try high(2)});
}\n`;
      const { status, err, lines } = await run(text);
      assert.equal(status, "error");
      assert.match(
        err,
        /^2\nerror: TooMuch\nmain\.zig:3:16: in main\.low\n.*\n.*\nmain\.zig:7:12: in main\.high\n.*\n.*\nmain\.zig:16:\d+: in main\.main\n.*\n.*\n$/,
      );
      assert.deepEqual(lines, [3]);
      // One that is caught leaves nothing for a later panic to show.
      const both = await run(
        main(
          '    low() catch |e| std.debug.panic("no: {t}", .{e});',
          "fn low() !void {\n    return error.Mine;\n}",
        ),
      );
      assert.match(both.err, /panic: no: Mine\n/);
    },
  ],
  [
    "a full stack, a status and too much memory are said in words",
    async () => {
      const deep =
        "fn deep(n: u64) u64 {\n    var room: [64]u64 = @splat(n);\n    _ = &room;\n    return deep(n + 1) + room[@intCast(n % 64)];\n}";
      await fails(main('    std.debug.print("{d}", .{deep(0)});', deep), /The stack is full/);
      await fails(main("    std.process.exit(3);"), /^The program ended with status 3\.\n$/, []);
      await fails(
        main(
          "    const all = try std.heap.page_allocator.alloc(u8, 3 << 30);\n    @memset(all, 0);",
        ),
        /^error: OutOfMemory\n/,
        [4],
      );
      const gives = main(
        '    const all = try std.heap.page_allocator.alloc(u8, 200 << 20);\n    @memset(all, 1);\n    std.debug.print("{d}\\n", .{all[all.len - 1]});',
      );
      assert.equal((await run(gives)).err, "1\n");
    },
  ],
  [
    "a text with an error does not run: each error has its place",
    async () => {
      await fails(
        main("    const n: u8 = 300;\n    _ = n;"),
        /^main\.zig:4:19: error: type 'u8' cannot represent integer value '300'\n/,
        [4],
      );
      await fails(
        main('    std.debug.print("{d}\\n", .{"text"});'),
        /^std\/Io\/Writer\.zig:\d+:\d+: error: invalid format string 'd'[\s\S]*referenced by:\n[\s\S]*main\.zig:4:\d+/,
        [4],
      );
      await fails("fn f() void {}\n", /^There is nothing to run here/);
      // Zig checks what a program uses, and the syntax of all.
      await fails(main("    const x = 1;"), /error: unused local constant/, [4]);
    },
  ],
  [
    "each test has a verdict, with the place where it failed",
    async () => {
      const text = `${STD}const testing = std.testing;
fn add(a: u8, b: u8) u8 {
    return a + b;
}
test "adds" {
    try testing.expectEqual(3, add(1, 2));
}
test "fails" {
    try testing.expectEqual(5, add(2, 2));
}
test add {
    std.debug.print("a line\\n", .{});
}
test "leaks" {
    _ = try testing.allocator.alloc(u8, 4);
}
test "skips" {
    return error.SkipZigTest;
}\n`;
      const { status, found, err } = await verdicts(text);
      assert.equal(status, "error");
      assert.deepEqual(
        found.map(({ name, ok }) => [name, ok]),
        [
          ["adds", true],
          ["fails", false],
          ["add", true],
          ["leaks", false],
          ["skips", true],
        ],
        JSON.stringify(found),
      );
      assert.match(
        found[1]?.message ?? "",
        /^expected 5, found 4\nerror\.TestExpectedEqual\n[\s\S]*main\.zig:10:5: in main\.test\.fails/,
      );
      assert.match(found[3]?.message ?? "", /leaked/);
      assert.match(err, /a line/);
      const panics = await verdicts(
        `${STD}test "one" {}\ntest "two" {\n    unreachable;\n}\ntest "three" {}\n`,
      );
      assert.deepEqual(
        [panics.status, ...panics.found.map((v) => v.ok), panics.err],
        ["error", true, false, "1 test did not run.\n"],
      );
      assert.match(
        panics.found[1]?.message ?? "",
        /panic: reached unreachable code\nmain\.zig:4:5: in main\.test\.two/,
      );
    },
  ],
  [
    "the hidden tests of an exercise judge the reader's code",
    async () => {
      const setup = STD.trimEnd();
      const tests = 'test "doubles" {\n    try std.testing.expectEqual(4, double(2));\n}\n';
      const right = await verdicts("fn double(n: u8) u8 {\n    return 2 * n;\n}\n", {
        setup,
        tests,
      });
      assert.deepEqual([right.status, right.found], ["ok", [{ name: "doubles", ok: true }]]);
      const wrong = await verdicts("fn double(n: u8) u8 {\n    return n;\n}\n", { setup, tests });
      assert.match(wrong.found[0]?.message ?? "", /expected 4, found 2[\s\S]*tests:2:5/);
      const error = await verdicts("fn double(n: u8) u8 {\n    return m;\n}\n", { setup, tests });
      assert.match(error.err, /^main\.zig:2:12: error: use of undeclared identifier 'm'/);
      assert.deepEqual(error.lines, [3]);
    },
  ],
  [
    "files beside the code are imported, embedded and read, and each program has its own",
    async () => {
      const text = `${STD}const words = @import("lib/words.zig");
pub fn main(init: std.process.Init) !void {
    var buffer: [16]u8 = undefined;
    const read = try std.Io.Dir.cwd().readFile(init.io, "data.txt", &buffer);
    std.debug.print("{s} {s} {s}\\n", .{ words.hello, @embedFile("data.txt"), read });
    try std.Io.Dir.cwd().writeFile(init.io, .{ .sub_path = "new", .data = "x" });
}\n`;
      const files = { "lib/words.zig": 'pub const hello = "Hello";\n', "data.txt": "data" };
      for (let i = 0; i < 2; i++)
        assert.equal((await run(text, { files })).err, "Hello data data\n");
      const broken = { ...files, "lib/words.zig": "pub const hello = 1 +;\n" };
      await fails(text, /^lib\/words\.zig:1:\d+: error: /, [2], { files: broken });
      const kept = `${STD}pub fn main(init: std.process.Init) !void {\n    _ = try std.Io.Dir.cwd().statFile(init.io, "new", .{});\n}\n`;
      await fails(kept, /error: FileNotFound/);
    },
  ],
  [
    "hidden lines are named as such, and the reader's lines count from 1",
    async () => {
      const setup = `${STD}fn hidden(n: u8) u8 {\n    return n - 1;\n}`;
      const code = 'pub fn main() void {\n    std.debug.print("{d}", .{hidden(0)});\n}\n';
      await fails(
        code,
        /integer overflow\nhidden lines:3:14: in main\.hidden\n[\s\S]*\nmain\.zig:2:\d+: in main\.main/,
        [6],
        { setup },
      );
      await fails(
        "pub fn main() void {\n    hidden(1);\n}\n",
        /^main\.zig:2:11: error: value of type 'u8' ignored/,
        [6],
        { setup },
      );
    },
  ],
  [
    "programs that run at once are each on their own, and Stop ends one without end",
    async () => {
      const text = `${STD}var seen: u8 = 0;
pub fn main(init: std.process.Init) !void {
    const args = try init.minimal.args.toSlice(init.arena.allocator());
    seen += 1;
    std.debug.print("{s} {d}\\n", .{ args[1], seen });
    if (args[1][0] == '2') return error.Two;
}\n`;
      const all = await Promise.all(["1", "2", "3"].map((n) => run(text, { argv: [n] })));
      assert.deepEqual(
        all.map(({ status, err }) => [status, err.split("\n")[0]]),
        [
          ["ok", "1 1"],
          ["error", "2 1"],
          ["ok", "3 1"],
        ],
      );
      const order: string[] = [];
      // One that sleeps lets the others run, and Stop ends its sleep.
      const sleeps = `${STD}pub fn main(init: std.process.Init) !void {
    std.debug.print("asleep", .{});
    try init.io.sleep(.fromSeconds(100_000), .awake);
}\n`;
      const wake = new AbortController();
      await new Promise<void>((asleep, fails) => {
        const slept = produce("run", sleeps, {}, { signal: wake.signal, onItems: () => asleep() });
        assert
          .rejects(slept, { name: "AbortError" })
          .then(() => order.push("stopped"))
          .catch(fails);
      });
      order.push((await run(main('    std.debug.print("awake", .{});'))).err);
      wake.abort();
      order.push((await run(main('    std.debug.print("again", .{});'))).err);
      assert.deepEqual(order, ["awake", "stopped", "again"]);
      const stop = new AbortController();
      const endless = main('    std.debug.print("goes\\n", .{});\n    while (true) {}');
      const options = { signal: stop.signal, onItems: () => stop.abort() };
      await assert.rejects(produce("run", endless, {}, options), { name: "AbortError" });
      assert.equal((await run(main('    std.debug.print("1", .{});'))).err, "1");
    },
  ],
  [
    "an edit that leaves the text as long as it was is another program",
    async () => {
      for (const n of [1, 2, 3])
        assert.equal((await run(main(`    std.debug.print("${n}", .{});`))).err, `${n}`);
    },
  ],
  [
    "ZIR, AIR and the WebAssembly show the reader's functions",
    async () => {
      const text = `${STD}fn sum(a: u32, b: u32) u32 {\n    return a + b;\n}\npub fn main() void {\n    std.debug.print("{d}\\n", .{sum(1, 2)});\n}\n`;
      const [zir, air, wasm] = await Promise.all(
        ["zir", "air", "wasm"].map(async (id) => {
          const made = await produce(id, text);
          assert.equal(made.status, "ok", JSON.stringify(made.items).slice(0, 500));
          return made.items[0]?.data as { text: string; mappings?: unknown[] };
        }),
      );
      assert.match(zir?.text ?? "", /^%0 = extended\(struct_decl/);
      assert.match(air?.text ?? "", /^main\.sum:\n[\s\S]*add_with_overflow\(/m);
      assert.doesNotMatch(air?.text ?? "", /^(?!main\.)\w.*:$/m);
      assert.match(wasm?.text ?? "", /^\(func \$main\.sum [\s\S]*i32\.add/m);
      assert.doesNotMatch(wasm?.text ?? "", /^\(func \$debug/m);
      assert.match(JSON.stringify(wasm?.mappings), /"to":\{"start":\{"line":2,"character":4\}/);
      // Tests have functions of their own.
      const tests = await produce(
        "wasm",
        `${STD}test "a" {\n    try std.testing.expect(true);\n}\n`,
      );
      assert.match(JSON.stringify(tests.items), /main\.test\.a/);
      const wrong = shown(await produce("wasm", main("    const n: u8 = 300;\n    _ = n;")));
      assert.deepEqual([wrong.status, wrong.lines], ["error", [4]]);
    },
  ],
  [
    "the editor: hover, completion, definition, uses, formatting",
    async () => {
      const text = `${STD}const Point = struct {\n    x: f32,\n    y: f32,\n    /// Its length.\n    fn length(p: Point) f32 {\n        return @sqrt(p.x * p.x + p.y * p.y);\n    }\n};\npub fn main() void {\n    const p: Point = .{ .x = 3, .y = 4 };\n    std.debug.print("{d}\\n", .{p.length()});\n}\n`;
      const uri = pkg.open(text, { uri: "playground:///editor/main.zig" });
      assert.deepEqual(await pkg.diagnostics(uri), []);
      const ask = (method: string, line: number, character: number) =>
        pkg.request(method, { textDocument: { uri }, position: { line, character } });
      const { contents } = (await ask("textDocument/hover", 11, 34)) as { contents: unknown };
      const hover = hoverText(contents);
      assert.match(hover, /fn length\(p: Point\) f32[\s\S]*Its length\./);
      assert.doesNotMatch(hover, /Go to/);
      const definition = (await ask("textDocument/definition", 11, 34)) as { uri: string };
      assert.match(JSON.stringify(definition), /editor\/main\.zig.*"line":5/);
      assert.match(
        JSON.stringify(await ask("textDocument/definition", 11, 15)),
        /playground:\/\/outside\//,
      );
      const uses = (await ask("textDocument/documentHighlight", 10, 10)) as unknown[];
      assert.equal(uses.length, 2);
      const completion = JSON.stringify(await ask("textDocument/completion", 11, 33));
      for (const label of ["length", "x", "y"])
        assert.ok(completion.includes(`"label":"${label}"`), completion);
      const loose = pkg.open("fn f()void{return ;}\n", { uri: "playground:///loose/main.zig" });
      const edits = await pkg.request("textDocument/formatting", {
        textDocument: { uri: loose },
        options: { tabSize: 4, insertSpaces: true },
      });
      assert.ok(Array.isArray(edits) && edits.length > 0, JSON.stringify(edits));
    },
  ],
  [
    "the editor's errors: of the syntax, and of types, once and in one list",
    async () => {
      const lists: [uri: string, lines: number[]][] = [];
      pkg.onNotification("textDocument/publishDiagnostics", (params) => {
        const { uri, diagnostics } = params as {
          uri: string;
          diagnostics: { range: { start: { line: number } } }[];
        };
        lists.push([uri, diagnostics.map((d) => d.range.start.line)]);
      });
      const of = async (name: string, text: string) => {
        const uri = pkg.open(text, { uri: `playground:///${name}/main.zig` });
        const found = await pkg.diagnostics(uri);
        assert.deepEqual(
          lists.filter(([own]) => own === uri).map(([, lines]) => lines),
          [found.map((d) => d.range.start.line)],
        );
        return found.map((d) => [d.range.start.line, plain(d.message).split("\n")[0]]);
      };
      const [syntax] = await of("syntax", "pub fn main() void {\n    const a = 1\n}\n");
      assert.match(String(syntax), /^1,expected ';'/);
      assert.deepEqual(
        await of(
          "types",
          main(
            '    const n: u8 = "one";\n    _ = n;',
            'fn other() u8 {\n    return "two";\n}\ntest {\n    _ = other();\n}',
          ),
        ),
        [[3, "expected type 'u8', found '*const [3:0]u8'"]],
      );
      assert.match(
        String(await of("tests", 'test {\n    const n: u8 = "one";\n    _ = n;\n}\n')),
        /^1,expected type 'u8'/,
      );
    },
  ],
];

let failed = 0;
for (const [name, check] of checks)
  try {
    await check();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${name}\n${error instanceof Error ? error.message : error}`);
  }
await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
