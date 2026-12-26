/**
 * Runs the Effekt package's examples through its compiler worker, under Node.js
 * in the world the sandbox frame gives it (the conformance kit's host), and
 * compares each with its `.expected` file. Run by the `effekt-examples` check:
 *
 *   node languages/effekt/check.ts <package-dir> <examples-dir>
 *
 * Every `<name>.effekt` of the examples directory runs twice (a second run shows
 * that runs do not affect each other). A program that compiles prints its
 * text, which must equal `<name>.expected`. A name ending in `error` must
 * fail to compile instead: its `.expected` lists the diagnostics, one per
 * line, as `line:column severity: first line of the message`. (The
 * conformance kit takes only examples that run, so these are checked here.)
 * The fixed programs after that cover a warning, a runtime error, a program that
 * waits, one without `main` (and the phase that found it), newer syntax and printing,
 * and a missing import; then the language server: a
 * diagnostic's help and phase, hover in a program with a type error, and definitions.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { itemsToText, startPackage } from "@paidia/core/conformance";

const [dir, examples] = process.argv.slice(2);
if (!dir || !examples) throw new Error("usage: check.ts <package-dir> <examples-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

interface Run {
  status: string;
  text: string;
  /** What the program printed, in the pieces it was sent in. */
  prints: string[];
  diagnostics: string[];
  /** Each diagnostic's source, in the same order. */
  sources: string[];
}

let count = 0;
async function run(code: string): Promise<Run> {
  const uri = pkg.open(code, { uri: `playground:///check/p${++count}.effekt` });
  const result = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run" },
    { timeoutMs: 120_000 },
  );
  const { items } = result;
  const reported = items
    .filter((i) => i.kind === "application/vnd.playground.diagnostics+json")
    .flatMap(
      (i) =>
        i.data as {
          range: { start: { line: number; character: number } };
          severity: number;
          message: string;
          source?: string;
        }[],
    );
  const diagnostics = reported.map(
    (d) =>
      `${d.range.start.line + 1}:${d.range.start.character + 1} ${d.severity === 1 ? "error" : "warning"}: ${d.message.split("\n")[0]}`,
  );
  const sources = reported.map((d) => d.source ?? "");
  const prints = items.filter((i) => i.kind === "text/x-ansi").map((i) => itemsToText([i]));
  return { status: result.status, text: itemsToText(items), prints, diagnostics, sources };
}

let failed = 0;
function expect(name: string, condition: boolean, detail: () => string) {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${detail()}`);
  }
}

const names = (await readdir(examples))
  .filter((f) => f.endsWith(".effekt"))
  .map((f) => f.slice(0, -".effekt".length));
for (const name of names.sort()) {
  const code = await readFile(join(examples, `${name}.effekt`), "utf8");
  const expected = await readFile(join(examples, `${name}.expected`), "utf8");
  const fails = name.endsWith("error");
  for (const round of [1, 2]) {
    const got = await run(code);
    const shown = fails ? `${got.diagnostics.join("\n")}\n` : got.text;
    expect(
      `examples/${name} (run ${round})`,
      shown === expected && got.status === (fails ? "error" : "ok"),
      () =>
        `status ${got.status}, got ${JSON.stringify(shown)}, expected ${JSON.stringify(expected)}`,
    );
  }
}

{
  // A warning does not stop the program: `$` in a string without an interpolator draws one.
  const interpolation = ["$", "{n}"].join("");
  const got = await run(`def main() = {\n  val n = "x"\n  println("${interpolation}")\n}\n`);
  expect(
    "a warning comes with a program that runs",
    got.status === "ok" &&
      got.prints.join("") === "x\n" &&
      got.diagnostics.some((d) => d.includes("warning")),
    () => JSON.stringify(got),
  );
}
{
  const got = await run(
    'def main(): Unit = {\n  println("before")\n  panic("boom")\n  println("after")\n}\n',
  );
  expect(
    "a runtime error comes after what was printed",
    got.status === "error" &&
      got.prints.join("") === "before\n" &&
      got.diagnostics.some((d) => d.includes("boom")),
    () => JSON.stringify(got),
  );
}
{
  const got = await run(
    'import io/time\n\ndef main() = {\n  println("one")\n  sleep(100)\n  println("two")\n  panic("boom")\n  println("three")\n}\n',
  );
  expect(
    "a program that waits: all it prints, each text when it comes, and an error after that",
    got.status === "error" &&
      got.prints.join("") === "one\ntwo\n" &&
      got.prints.includes("one\n") &&
      got.diagnostics.some((d) => d.includes("boom")),
    () => JSON.stringify(got),
  );
}
{
  const got = await run("import args\n\ndef main() = println(commandLineArgs().size)\n");
  expect("a program's arguments: none", got.status === "ok" && got.text === "0\n", () =>
    JSON.stringify(got),
  );
}
{
  const got = await run('def hello() = println("hi")\n');
  expect(
    "a program without main, the phase that found it as the source",
    got.status === "error" &&
      got.diagnostics.includes("1:1 error: No main function defined") &&
      got.sources.includes("effekt [deadcode-elimination]"),
    () => JSON.stringify(got),
  );
}
{
  // Syntax and printing newer than 0.82.0: an integer in eight hex digits, raw lines (no
  // escapes; a line in a row joins with a newline), and `println` of a record through the
  // `show` the compiler derives for it.
  const got = await run(
    'record P(x: Int, y: String)\n\ndef main() = {\n  println(0xDEADBEEF)\n  val s =\n    #| a "raw" \\ line\n    #| and the next\n  println(s)\n  println(P(1, "a"))\n}\n',
  );
  expect(
    "hex integers, raw lines and println of a record",
    got.status === "ok" && got.text === '3735928559\n a "raw" \\ line\n and the next\nP(1, a)\n',
    () => JSON.stringify(got),
  );
}
{
  const got = await run("import nothing/here\n\ndef main() = println(1)\n");
  expect(
    "a missing import is reported at its line",
    got.status === "error" && got.diagnostics[0]?.startsWith("1:") === true,
    () => JSON.stringify(got),
  );
}

// The language server: the compiler's help and phase, and types in a program with a type error.
{
  const lsp = await startPackage(dir, { roles: ["lsp"], variant: 0 });
  const typo = lsp.open("def main() = {\n  val count = 1\n  println(coutn)\n}\n", {
    uri: "playground:///check/typo.effekt",
  });
  const got = await lsp.diagnostics(typo, { timeoutMs: 120_000 });
  expect(
    "a diagnostic carries the compiler's help and the phase that reported it",
    got.some(
      (d) => d.message.includes("help: Did you mean count?") && d.source === "effekt [namer]",
    ),
    () => JSON.stringify(got),
  );
  const broken = lsp.open(
    '/// Doubles a number.\ndef double(x: Int): Int = x * 2\n\ndef main() = {\n  val n: Int = "one"\n  println(double(3))\n}\n',
    { uri: "playground:///check/broken.effekt" },
  );
  const hover = JSON.stringify(
    await lsp.request(
      "textDocument/hover",
      { textDocument: { uri: broken }, position: { line: 5, character: 11 } },
      { timeoutMs: 120_000 },
    ),
  );
  expect(
    "hover gives the type and documentation in a program with a type error",
    hover.includes("def double(x: Int): Int") &&
      hover.includes("Doubles a number.") &&
      !hover.includes("As declared"),
    () => hover,
  );
  // A parameter is not the declaration that has its name.
  const shadowed = lsp.open(
    "def n(): Int = 1\ndef twice(n: Int) = n * 2\ndef main() = println(n())\n",
    {
      uri: "playground:///check/shadowed.effekt",
    },
  );
  const lead = (line: number, character: number) =>
    lsp.request(
      "textDocument/definition",
      { textDocument: { uri: shadowed }, position: { line, character } },
      { timeoutMs: 120_000 },
    );
  const found = JSON.stringify([await lead(1, 20), await lead(2, 21)]);
  expect(
    "a definition is the declaration's, and none for a parameter of its name",
    /^\[null,\[\{.*"start":\{"line":0,"character":4\}/.test(found),
    () => found,
  );
  await lsp.close();
}

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
