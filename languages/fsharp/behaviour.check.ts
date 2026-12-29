/**
 * Checks what the F# package promises beyond its examples: how a run ends, the lines a page hides,
 * programs that end the compiler, the inferred types, and the editor's answers. What .NET cannot do
 * in a page is C#'s check (languages/csharp/behaviour.check.ts), on the same runtime.
 *
 *   node languages/fsharp/behaviour.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { type Range, started } from "../_dotnet/check.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");
const { at, check, end, fixes, open, pkg, places, produce, renamed, run } = await started(dir);

const hover = async (text: string) => JSON.stringify(await at("hover", text));
const complete = async (text: string) =>
  (await at<{ label: string }[]>("completion", text)).map(({ label }) => label);

await check("how a program ends", async () => {
  const exit = await run('printfn "a"\nexit 300\nprintfn "b"\n');
  assert.deepEqual(
    [exit.status, exit.out, exit.err],
    ["error", "a\n", "The program ended with exit status 44.\n"],
  );
  const main = await run('[<EntryPoint>]\nlet main args = printfn "%d" args.Length; 0\n', {
    argv: ["x"],
  });
  assert.deepEqual([main.status, main.out], ["ok", "1\n"]);
  const turns = "let rec even n = n = 0 || odd (n - 1)\nand odd n = n <> 0 && even (n - 1)\n";
  assert.equal((await run(`${turns}printf "%b" (even 1000000)`)).out, "true");
  const deep = await run('let rec f n = f (n + 1) + 1\nprintfn "%d" (f 0)\n');
  assert.equal(deep.status, "error");
  assert.match(deep.err, /Stack overflow\./);
  assert.equal((await run('printf "%d" 1')).out, "1");
  const thread = await run("System.Threading.Thread(fun () -> ()).Start()\n");
  assert.match(thread.err, /PlatformNotSupportedException.*thread/i);
});

await check("a warning goes with the run", async () => {
  const { status, out, err } = await run(
    'let f x = match x with Some y -> y\nprintf "%d" (f (Some 1))\n',
  );
  assert.deepEqual([status, out], ["ok", "1"]);
  assert.match(err, /^\(1,17\): warning FS0025: Incomplete pattern matches/);
});

await check("an exception's line, and the lines a page hides", async () => {
  const text = 'let half n = 10 / n\nprintfn "%d" (half 5)\nprintfn "%d" (half 0)\n';
  const plain = await run(text);
  assert.equal(plain.diagnostics[0]?.range.start.line, 0);
  assert.match(plain.err, /in Program\.fs:line 1\n.*in Program\.fs:line 3/);
  const hidden = await run(text, { firstLine: 1 });
  assert.match(hidden.err, /in hidden code:line 1\n.*in Program\.fs:line 2/);
  assert.equal(hidden.diagnostics[0]?.range.start.line, 2);
  // Top-level code is one method, whose lines come from both parts.
  const both = await run('let none: int list = []\nprintfn "%d" (List.head none)\n', {
    firstLine: 1,
  });
  assert.equal(both.diagnostics[0]?.range.start.line, 1);
  assert.match(both.err, /in Program\.fs:line 1/);
  const refused = await run('let a = 1\nlet b: int = "one"\n', { firstLine: 1 });
  assert.deepEqual(
    refused.diagnostics.map((d) => [d.code, d.range.start.line]),
    [["FS0001", 1]],
  );
});

await check("a program too deep for the compiler is told so, and the next compiles", async () => {
  const told = await run(`let n = ${"(".repeat(20_000)}1${")".repeat(20_000)}`);
  assert.equal(told.status, "error");
  assert.match(told.diagnostics[0]?.message ?? "", /nested too deeply|too complex/);
  assert.equal((await run('printf "%d" 2')).out, "2");
});

await check("a long program", async () => {
  const lines = Array.from({ length: 600 }, (_, n) => `let f${n} x = x + ${n}`);
  const { out } = await run(`${lines.join("\n")}\nprintfn "%d" (f599 1)\n`);
  assert.equal(out, "600\n");
});

await check("the inferred types, and the instructions with the reader's lines", async () => {
  const types = await produce("types", "let twice f x = f (f x)\nlet four = twice ((+) 1) 2\n");
  const listing = types.items[0]?.data as { text: string };
  assert.match(listing.text, /val twice: f: \('a -> 'a\) -> x: 'a -> 'a/);
  assert.match(listing.text, /val four: int/);
  const { items } = await produce("il", "let n = 1\nSystem.Console.WriteLine(n + 1)\n");
  const il = items[0]?.data as { text: string; mappings: { source: Range; target: Range }[] };
  assert.match(il.text, /System\.Console::WriteLine\(int32\)/);
  assert.ok(il.mappings.length > 0);
});

await check("diagnostics", async () => {
  const uri = open('let one: int = "one"\nlet f x = match x with Some y -> y\n');
  const found = await pkg.diagnostics(uri);
  assert.deepEqual(
    found.map((d) => [d.code, d.severity]),
    [
      ["FS0001", 1],
      ["FS0025", 2],
    ],
  );
});

await check("hover, completion and signatures", async () => {
  assert.match(await hover("List.ma|p id [ 1 ]"), /Builds a new collection/);
  assert.match(await hover("/// Doubles.\nlet dou|ble n = n * 2"), /Doubles/);
  assert.match(await hover("System.Console.Write|Line 1"), /standard output stream/);
  const members = await complete('let words = [ "a" ]\nwords.|');
  for (const name of ["Head", "Length"]) assert.ok(members.includes(name), name);
  assert.ok((await complete("let x = Seq.f|")).includes("filter"));
  assert.ok((await complete("open System.Te|")).includes("Text"));
  assert.ok((await complete('let name = "a"\nlet s = $"{na|}"')).includes("name"));
  for (const text of ["// the prin|", 'let s = "the prin|"', "(* the\nprin| *)"])
    assert.deepEqual(await complete(text), [], text);
  const help = await at<{ signatures: { label: string }[] }>(
    "signatureHelp",
    "System.Math.Max(1, |)",
  );
  assert.ok(help.signatures.length > 1);
});

await check("references and rename", async () => {
  const shapes = [
    "[<AbstractClass>]",
    "type Shape() =",
    "  abstract Area: unit -> float",
    "type Square(side: float) =",
    "  inherit Shape()",
    "  override _.Area() = side * side",
    '  override _.ToString() = $"{side}"',
    "let area (shape: Shape) = shape.Area()",
    'printfn "%f" (Square(2.0).Ar|ea() + area (Square 1.0))',
    "",
  ].join("\n");
  const plain = shapes.replace("|", "");
  // Those of the method that it overrides too, and not the function's.
  assert.deepEqual(await places(shapes), ["2:11", "5:13", "7:32", "8:26"]);
  assert.deepEqual(await places(shapes, false), ["7:32", "8:26"]);
  assert.deepEqual(await places(plain.replace("Square", "Squ|are")), ["3:5", "8:14", "8:41"]);
  assert.equal(await renamed(shapes, "Size"), plain.replaceAll("Area", "Size"));
  const swap = "let swap (one: 'A|, two: 'A) = two, one\n";
  assert.equal(await renamed(swap, "Item"), "let swap (one: 'Item, two: 'Item) = two, one\n");

  const library = /not those of a library/;
  assert.match(await renamed(plain.replace("ToStr", "ToStr|"), "Text"), library);
  assert.match(await renamed('print|fn "a"', "say"), library);
  for (const name of ["1a", "type"]) assert.match(await renamed("let |a = 1", name), /not allow/);
  const add = 'let one = 1\nlet add two = one + two\nprintfn "%d" (add 2)\n';
  assert.match(await renamed(add.replace("one", "o|ne"), "two"), /something else/);
  assert.match(await renamed(add.replace("two", "t|wo"), "one"), /something else/);
  // A longer name would leave the second line before the first one's column.
  assert.match(await renamed("let a| = let b = 1\n        b + 1\n", "longer"), /have errors/);
});

await check("a type that needs an open, and a name that is misspelt", async () => {
  const text = "module Program\nlet half = Math.Round(0.5)\nlet text = StringBuilder()\n";
  const opened = (name: string) => text.replace("Program\n", `Program\nopen ${name}\n`);
  assert.deepEqual((await fixes(text)).slice(0, 2), [
    ["open System", opened("System")],
    ["open System.Text", opened("System.Text")],
  ]);
  assert.deepEqual(await fixes('let n = "a".Lenght\n'), [
    ["Change to “Length”", 'let n = "a".Length\n'],
  ]);
  assert.ok((await complete("let text = StringBu|")).includes("StringBuilder"));
});

end();
