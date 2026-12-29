/**
 * Checks what the C# package promises beyond its examples: what a page's one thread cannot do and how
 * it says so, how a run ends, the lines a page hides, programs that end the compiler, and the
 * editor's answers.
 *
 *   node languages/csharp/behaviour.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { type Range, started } from "../_dotnet/check.ts";
import { lateLines } from "../late-lines.check.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");
const { at, check, end, fixes, open, pkg, places, produce, renamed, run } = await started(dir);

const hover = async (text: string) => JSON.stringify(await at("hover", text));
const complete = async (text: string) =>
  (await at<{ label: string }[]>("completion", text)).map(({ label }) => label);

await check("what needs a thread or the network of its own says so", async () => {
  const cases: [code: string, says: RegExp][] = [
    ["new Thread(() => { }).Start();", /PlatformNotSupportedException.*thread/i],
    ['await new HttpClient().GetStringAsync("https://example.org");', /network/i],
    ['new System.Net.Sockets.TcpClient("localhost", 80);', /no network here/],
    ['System.Diagnostics.Process.Start("ls");', /PlatformNotSupportedException/],
    ["System.Security.Cryptography.MD5.HashData([1]);", /MD5/],
    ["System.Security.Cryptography.Aes.Create();", /no ciphers.*AES/],
    ["new ManualResetEvent(false).WaitOne();", /never end/],
    ["new TaskCompletionSource().Task.Wait();", /never end/],
    // A task finds it, whose exception nobody asks for.
    [
      "object l = new(); lock (l) { Task.Run(() => { lock (l) { } }); Task.Run(async () => await Task.Delay(9)).Wait(); }",
      /wait for a lock would never end/,
    ],
    [
      "var b = new Barrier(2); void Two() { b.SignalAndWait(); b.SignalAndWait(); } Task.WaitAll(Task.Run(Two), Task.Run(Two));",
      /never end/,
    ],
  ];
  for (const [code, says] of cases) {
    const { status, err } = await run(code);
    assert.equal(status, "error", code);
    assert.match(err, says);
  }
});

await check("what one thread makes different is said", async () => {
  assert.match((await run("_ = Task.Run(() => Console.Write(1));")).err, /^A task was not run/);
  const slept = await run("Task.Run(() => Thread.Sleep(90)); Thread.Sleep(9);");
  assert.match(slept.err, /^Note: a task goes on longer/m);
});

await check("the warnings go with the run, in the order of the lines", async () => {
  const { status, out, err, diagnostics } = await run(
    'int hidden = 1;\nint unused = 2;\nstring s = null;\nConsole.Write("a" + s);\n',
    { firstLine: 1 },
  );
  assert.deepEqual([status, out], ["ok", "a"]);
  assert.match(err, /^\(1,5\): warning CS0219: .*'unused'.*\n\(2,12\): warning CS8600: .*\n$/);
  assert.deepEqual(
    diagnostics.map((d) => [d.code, d.severity, d.range.start.line]),
    [
      ["CS0219", 2, 1],
      ["CS8600", 2, 2],
    ],
  );
});

await check("how a program ends", async () => {
  const exit = await run('Console.Write("a"); Environment.Exit(300); Console.Write("b");');
  assert.deepEqual(
    [exit.status, exit.out, exit.err],
    ["error", "a", "The program ended with exit status 44.\n"],
  );
  assert.ok(exit.items.at(-1)?.id, "what is said of the end is kept apart");
  assert.equal((await run("Environment.ExitCode = 5; return 0;")).status, "ok");
  assert.equal((await run("return 0;")).status, "ok");
  assert.match((await run('Environment.FailFast("over");')).err, /over/);
  const deep = await run("int F(int n) => F(n + 1) + 1; F(0);");
  assert.equal(deep.status, "error");
  assert.match(deep.err, /Stack overflow\./);
  const full = await run(
    "var all = new List<byte[]>(); while (true) { var one = new byte[50_000_000]; Array.Fill(one, (byte)1); all.Add(one); }",
  );
  assert.equal(full.status, "error");
  assert.match(full.err, /OutOfMemoryException|out of memory/i);
  assert.equal((await run("Console.Write(1);")).out, "1");
});

await check("an exception's line, and the lines a page hides", async () => {
  const text =
    "int Half(int n) => n / 2 + 1 / n;\nConsole.WriteLine(Half(4));\nConsole.WriteLine(Half(0));\n";
  const plain = await run(text);
  assert.equal(plain.diagnostics[0]?.range.start.line, 0);
  assert.match(plain.err, /in Program\.cs:line 1\n.*in Program\.cs:line 3/);
  const hidden = await run(text, { firstLine: 1 });
  assert.match(hidden.err, /in hidden code:line 1\n.*in Program\.cs:line 2/);
  assert.equal(hidden.diagnostics[0]?.range.start.line, 2);
  const refused = await run('int a = 1;\nint b = "one";\n', { firstLine: 1 });
  assert.deepEqual(
    refused.diagnostics.map((d) => [d.code, d.range.start.line]),
    [["CS0029", 1]],
  );
});

await check("a program too deep for the compiler is told so, and the next compiles", async () => {
  const deep = `int n = ${"(".repeat(20_000)}1${")".repeat(20_000)};`;
  const told = await run(deep);
  assert.equal(told.status, "error");
  assert.match(told.diagnostics[0]?.message ?? "", /nested too deeply|too long or complex/);
  assert.equal((await run("Console.Write(2);")).out, "2");
});

await check("a long program", async () => {
  const lines = Array.from({ length: 500 }, (_, n) => `static int F${n}(int x) => x + ${n};`);
  const { out } = await run(`Console.WriteLine(F499(1));\n${lines.join("\n")}`);
  assert.equal(out, "500\n");
});

await check("the instructions, with the reader's lines", async () => {
  const { status, items } = await produce("il", "int n = 1;\nConsole.WriteLine(n + 1);\n");
  assert.equal(status, "ok");
  const il = items[0]?.data as { text: string; mappings: { source: Range; target: Range }[] };
  assert.match(il.text, /System\.Console::WriteLine\(int32\)/);
  assert.ok(il.mappings.length > 0);
  const hidden = await produce("il", "int a = 1;\nint n = a;\n", { firstLine: 1 });
  const from = (hidden.items[0]?.data as { mappings: { to: Range }[] } | undefined)?.mappings;
  assert.deepEqual([...new Set(from?.map(({ to }) => to.start.line))].sort(), [0, 1]);
});

await check("diagnostics, and the code of a generator", async () => {
  const uri = open('int one = "one";\nint two;\n');
  const found = await pkg.diagnostics(uri);
  assert.deepEqual(
    found.map((d) => [d.code, d.severity]),
    [
      ["CS0029", 1],
      ["CS0168", 2],
    ],
  );
  const regex = await run(
    'using System.Text.RegularExpressions;\nConsole.Write(P.Digits().Count("a1b22"));\nstatic partial class P { [GeneratedRegex(@"\\d+")] public static partial Regex Digits(); }',
  );
  assert.equal(regex.out, "2");
});

await check("hover, completion, signatures and formatting", async () => {
  assert.match(await hover("Console.Write|Line(1);"), /standard output stream/);
  assert.match(await hover("/// <summary>Doubles.</summary>\nint Dou|ble(int n) => n * 2;"), /int/);
  assert.match(await hover("var wo|rds = new List<string>();"), /List/);
  const words = "var words = new List<string>();\nwords.|";
  const members = await complete(words);
  for (const name of ["Add", "Count", "Where<>"]) assert.ok(members.includes(name), name);
  assert.ok((await complete("Con|")).includes("Console"));
  assert.ok((await complete("using System.Te|")).includes("Text"));
  const help = await at<{ signatures: { label: string }[]; activeParameter: number }>(
    "signatureHelp",
    "Math.Max(1, |)",
  );
  assert.ok(help.signatures.some(({ label }) => label.includes("int val1, int val2")));
  assert.equal(help.activeParameter, 1);
  const many = await at<typeof help>("signatureHelp", 'string.Concat("a", "b", "c", "d", "e", |)');
  assert.equal(many.activeParameter, 0);
  assert.deepEqual(await complete("class A\n{\n  override ToS|\n}"), ["ToString()"]);
  const uri = open("if(true){Console.WriteLine( 1 );}");
  const edits = (await pkg.request("textDocument/formatting", {
    textDocument: { uri },
    options: { tabSize: 4, insertSpaces: true },
  })) as { newText: string }[];
  assert.ok(edits.length > 0);
});

await check("references and rename", async () => {
  const shapes = [
    "Console.WriteLine(new Square(2).Area() + ((IShape)new Square(1)).Area());",
    "interface IShape { double Area(); }",
    'record Square(double Side) : IShape { public double Ar|ea() => Side * Side; public override string ToString() => $"{Side}"; }',
  ].join("\n");
  const plain = shapes.replace("|", "");
  assert.deepEqual(await places(shapes), ["0:32", "0:65", "1:26", "2:52"]);
  assert.deepEqual(await places(shapes, false), ["0:32", "0:65"]);
  assert.deepEqual(await places(plain.replace("new Sq", "new Sq|")), ["0:22", "0:54", "2:7"]);
  assert.deepEqual(await places("v|ar a = 1;\nvar b = 2;\n"), []);
  assert.equal(await renamed(shapes, "Size"), plain.replaceAll("Area", "Size"));
  const side = plain.replace("Side", "Si|de");
  assert.equal(await renamed(side, "Width"), plain.replaceAll("Side", "Width"));

  const library = /not those of a library/;
  assert.match(await renamed(plain.replace("ToStr", "ToStr|"), "Text"), library);
  assert.match(await renamed("Console.Write|Line(1);", "Say"), library);
  for (const name of ["1a", "class"]) assert.match(await renamed("int |a = 1;", name), /not allow/);
  // What another name hides, or is hidden by: Roslyn alone would give a program that means something else.
  const add = "int one = 1;\nint Add(int two) => one + two;\nConsole.Write(Add(2));\n";
  assert.match(await renamed(add.replace("one", "o|ne"), "two"), /something else/);
  assert.match(await renamed(add.replace("two", "t|wo"), "one"), /something else/);
  assert.equal(
    await renamed("class A { int size; void Set(int n) { si|ze = n; } }", "n"),
    "class A { int n; void Set(int n) { this.n = n; } }",
  );
});

await check("a type that needs a using", async () => {
  const text = "using System.Text.Json; // JSON\nvar text = new StringBuilder();\n";
  assert.deepEqual(await fixes(text), [
    ["using System.Text;", text.replace("JSON\n", "JSON\nusing System.Text;\n")],
  ]);
  assert.deepEqual(
    (await fixes("[JsonPropertyName] class A;")).map(([title]) => title),
    ["using System.Text.Json.Serialization;"],
  );
  assert.ok((await complete("var text = new StringBu|")).includes("StringBuilder"));
  assert.ok(!(await complete("Console.StringBu|")).includes("StringBuilder"));
});

await check("one that printed much and then computes shows each line as it prints it", async () => {
  const text = [
    "for (var i = 0; i < 10600; i++) Console.WriteLine(i);",
    "var start = DateTime.Now;",
    "while ((DateTime.Now - start).TotalSeconds < 0.5) { }",
    'Console.WriteLine("step");',
    'Console.WriteLine("loss");',
    "while (true) { }",
  ].join("\n");
  assert.equal(await lateLines(pkg, text, 10_600), "step loss");
});

end();
