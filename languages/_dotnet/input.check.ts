/**
 * Checks that the reader's input and arguments reach a program, and that nothing of a run is left
 * for the next: one after another in the same worker, as the playgrounds of a page run.
 *
 *   node languages/_dotnet/input.check.ts <package-dir>
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { started } from "./check.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");
const { language } = JSON.parse(readFileSync(join(dir, "config.json"), "utf8")) as {
  language: "csharp" | "fsharp";
};

const { run } = await started(dir, ["outputs"]);
let failed = 0;
function expect(name: string, got: { status: string; out: string; err: string }, out: string) {
  if (got.status === "ok" && got.out === out) return console.log(`ok   ${name}`);
  failed++;
  console.log(`FAIL ${name}: ${JSON.stringify(got)}, wanted ${JSON.stringify(out)}`);
}

const texts = {
  csharp: {
    lines: `string? line; while ((line = Console.ReadLine()) != null) Console.Write($"[{line}]");
Console.WriteLine(string.Join("|", args) + args.Length);`,
    // A static, a file, the culture, the console, an unhandled handler, a timer and a task.
    leave: `Left.Value++;
Console.WriteLine($"{Left.Value} {File.Exists("left.txt")} {System.Globalization.CultureInfo.CurrentCulture.Name} {Environment.GetEnvironmentVariable("LEFT")}");
File.WriteAllText("left.txt", "x");
Environment.SetEnvironmentVariable("LEFT", "x");
System.Globalization.CultureInfo.DefaultThreadCurrentCulture = System.Globalization.CultureInfo.CurrentCulture = new("de-DE");
new Timer(_ => Console.WriteLine("late timer"), null, 200, 50);
_ = Task.Run(async () => { while (true) { await Task.Delay(20); Console.WriteLine("late task"); } });
Console.SetOut(TextWriter.Null);
static class Left { public static int Value; }`,
  },
  fsharp: {
    lines: `open System
let rec read () =
    match Console.ReadLine() with
    | null -> ()
    | line -> printf "[%s]" line; read ()
read ()
let args = Environment.GetCommandLineArgs()[1..]
printfn "%s%d" (String.concat "|" args) args.Length`,
    leave: `open System
open System.IO
open System.Globalization
module Left =
    let mutable value = 0
Left.value <- Left.value + 1
let left = Environment.GetEnvironmentVariable "LEFT"
printfn "%d %b %s %s" Left.value (File.Exists "left.txt") CultureInfo.CurrentCulture.Name left
File.WriteAllText("left.txt", "x")
Environment.SetEnvironmentVariable("LEFT", "x")
CultureInfo.CurrentCulture <- CultureInfo "de-DE"
let rec late () = async {
    do! Async.Sleep 20
    Console.WriteLine "late"
    return! late () }
late () |> Async.Start
Console.SetOut TextWriter.Null`,
  },
}[language];

expect(
  "lines and arguments reach the program",
  await run(texts.lines, { stdin: "Ada é\n\nlast", argv: ["two words", "-x", "日本", ""] }),
  "[Ada é][][last]two words|-x|日本|4\n",
);
expect("with no input there is none", await run(texts.lines), "0\n");
const fresh = "1 False en-US \n";
const first = language === "csharp" ? fresh : fresh.replace("False", "false");
expect("a program that leaves much behind", await run(texts.leave), first);
expect("the next sees none of it", await run(texts.leave), first);
await new Promise((later) => setTimeout(later, 500));
expect("and hears none of it", await run(texts.lines, { stdin: "a" }), "[a]0\n");
const together = await Promise.all([
  run(texts.lines, { stdin: "one", argv: ["1"] }),
  run(texts.lines, { stdin: "two", argv: ["2"] }),
]);
expect("the first of two at once", together[0], "[one]11\n");
expect("the second of two at once", together[1], "[two]21\n");
process.exit(failed === 0 ? 0 : 1);
