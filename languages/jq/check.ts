/**
 * Checks the jq package's behaviour beyond the conformance kit's, under
 * Node.js in the world the sandbox frame gives a worker. Run by the
 * `jq-behaviour` check:
 *
 *   node languages/jq/check.ts <package-dir>
 *
 * The kit proves the workers answer; this proves what they answer: the
 * reader's input and arguments reach the filter (and an example on the input
 * the site gives it), long numbers keep their digits, errors have their
 * places, and what the editor says of a filter.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";
import { type Item, parseAnsi, type Range } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: check.ts <package-dir>");

const lsp = await startPackage(dir, { roles: ["lsp"], variant: 0 });
const run = await startPackage(dir, { roles: ["outputs"], variant: 0 });

interface Diagnostic {
  range: Range;
  severity: number;
  message: string;
}

let count = 0;
const open = (pkg: typeof lsp, text: string): string =>
  pkg.open(text, { uri: `playground:///check/p${++count}.jq` });

interface Produced {
  status: string;
  stdout: string;
  stderr: string;
  problems: Diagnostic[];
}

async function produce(
  filter: string,
  { firstLine = 0, ...input }: { stdin?: string; argv?: string[]; firstLine?: number } = {},
  colours = false,
): Promise<Produced> {
  const uri = open(run, filter);
  const { status, items } = await run.produce(
    { output: "run", textDocument: { uri, text: filter, firstLine }, trigger: "run", ...input },
    { timeoutMs: 60_000 },
  );
  const stream = (name: string) => {
    const text = items
      .filter((i: Item) => i.kind === "text/x-ansi")
      .map((i) => i.data as { stream: string; text: string })
      .filter((d) => d.stream === name)
      .map((d) => d.text)
      .join("");
    return colours
      ? text
      : parseAnsi(text)
          .map((part) => part.text)
          .join("");
  };
  return {
    status,
    stdout: stream("stdout"),
    stderr: stream("stderr"),
    problems: items
      .filter((i) => i.kind === "application/vnd.playground.diagnostics+json")
      .flatMap((i) => i.data as Diagnostic[]),
  };
}

let failed = 0;
function expect(name: string, condition: boolean, detail: () => string) {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${detail()}`);
  }
}
const show = (p: unknown) => JSON.stringify(p, null, 1).slice(0, 3000);

async function prints(
  name: string,
  filter: string,
  input: { stdin?: string; argv?: string[] },
  stdout: string,
) {
  const p = await produce(filter, input);
  expect(name, p.status === "ok" && p.stdout === stdout && p.stderr === "", () => show(p));
}

// Input and arguments.
const TWO = '{"a": 1}\n{"a": 2}\n';
await prints("each value of the input", ".a", { stdin: TWO }, "1\n2\n");
await prints("-s, -c", ".", { stdin: TWO, argv: ["-s", "-c"] }, '[{"a":1},{"a":2}]\n');
await prints("-n and inputs", "[inputs.a] | add", { stdin: TWO, argv: ["-n"] }, "3\n");
await prints("-r", '"a\\tb", "c"', { argv: ["-r"] }, "a\tb\nc\n");
await prints("-R", "length", { stdin: "one\nthree\n", argv: ["-R"] }, "3\n5\n");
await prints(
  "--arg, --argjson and --args",
  "[$name, $n + 1, $ARGS.positional[]]",
  { argv: ["-c", "--arg", "name", "two words", "--argjson", "n", "41", "--args", "x", "y"] },
  '["two words",42,"x","y"]\n',
);
await prints("no input: the filter runs on null", "[1, 2] | add", {}, "3\n");
await prints("an argument's value is no option", "$v", { argv: ["--arg", "v", "-s"] }, '"-s"\n');
{
  const p = await produce('.a // "none"', { argv: ["data.json"] });
  expect(
    "a file: there is none, also without an input",
    p.status === "error" &&
      p.stdout === "" &&
      p.stderr.startsWith("jq: error: Could not open file data.json: "),
    () => show(p),
  );
}
await prints("-s without input is jq's own empty array", ".", { argv: ["-s", "-c"] }, "[]\n");
await prints(
  "a filter that starts with a minus sign",
  "-1 | [., -2]",
  { argv: ["-c"] },
  "[-1,-2]\n",
);
await prints("text in UTF-8, in and out", '.["é"]', { stdin: '{"é":"日本 𝄞"}' }, '"日本 𝄞"\n');
await prints(
  "a long number keeps its digits",
  ".",
  { stdin: "100000000000000000000000000001\n" },
  "100000000000000000000000000001\n",
);
await prints(
  "regular expressions",
  '"aXbx" | gsub("(?<c>x)"; "<\\(.c)>"; "i")',
  {},
  '"a<X>b<x>"\n',
);
await prints(
  "dates",
  '0 | todate, strftime("%A"), strflocaltime("%Z")',
  {},
  '"1970-01-01T00:00:00Z"\n"Thursday"\n"UTC"\n',
);

// jq's own copy of NetBSD's `strptime`: musl's passes over `%s` and `%j`.
await prints(
  "dates read from text: seconds, the day of a year, a plain date with its weekday",
  '("1425599621" | strptime("%s") | mktime), ("2015 64" | strptime("%Y %j") | mktime | todate), ("2015-03-05" | strptime("%Y-%m-%d") | .[6])',
  {},
  '1425599621\n"2015-03-05T00:00:00Z"\n4\n',
);
await prints(
  "%D is month, day, year, read and written",
  '"03/05/15" | strptime("%D") | mktime | todate, strftime("%D")',
  {},
  '"2015-03-05T00:00:00Z"\n"03/05/15"\n',
);

{
  const p = await produce(".users[].name");
  expect(
    "no input, and an error for it: a note says why",
    p.status === "error" &&
      p.stderr ===
        "jq: error (at <stdin>:0): Cannot iterate over null (null)\nThere was no input, so the filter ran on null.\n",
    () => show(p),
  );
}
{
  const p = await produce(".", { stdin: '{"a": 1,}' });
  expect(
    "input that is not JSON: jq's message, no place in the filter",
    p.status === "error" && p.stderr.startsWith("jq: parse error: ") && p.problems.length === 0,
    () => show(p),
  );
}
{
  const p = await produce("false", { argv: ["-e"] });
  expect(
    "-e: the exit status is the run's",
    p.status === "error" && p.stdout === "false\n" && p.stderr === "jq ended with exit status 1.\n",
    () => show(p),
  );
}
{
  const p = await produce('{a: "x"}', { argv: ["-c"] }, true);
  const plain = await produce('{a: "x"}', { argv: ["-c", "-M"] }, true);
  expect(
    "coloured, and with -M not",
    p.stdout.includes("\u001b[") && plain.stdout === '{"a":"x"}\n',
    () => show([p, plain]),
  );
}
{
  const p = await produce("debug | stderr | halt_error", { stdin: '"over"' });
  expect(
    "debug, stderr and halt_error print beside the output",
    p.status === "error" && p.stdout === "" && p.stderr === '["DEBUG:","over"]\noverover',
    () => show(p),
  );
}
{
  // Deeper than the stack: a message, and a worker that still answers.
  const p = await produce("def f: 1 + f; f");
  const next = await produce("1");
  expect(
    "endless recursion ends with a message",
    p.status === "error" && p.stderr.includes("cannot allocate memory") && next.stdout === "1\n",
    () => show([p, next]),
  );
}

// The examples: the kit compares their text, and their status only beside `expected`,
// which would hold the colours. Then the one that comes with an input, on that.
const examples = join(dir, "examples");
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as {
  examples: { name: string; path: string; status?: string }[];
};
for (const { name, path, status = "ok" } of manifest.examples) {
  const p = await produce(readFileSync(join(dir, path), "utf8"));
  expect(`the example "${name}" ends with ${status}`, p.status === status, () => show(p));
}
{
  const p = await produce(readFileSync(join(examples, "input.jq"), "utf8"), {
    stdin: readFileSync(join(examples, "input.stdin"), "utf8"),
    argv: readFileSync(join(examples, "input.argv"), "utf8").trim().split(" "),
  });
  expect(
    "the input example on its input and arguments",
    p.status === "ok" && p.stdout === "Ada: 120\nGrace: 80\n",
    () => show(p),
  );
}

// What is wrong with a filter, in the editor and after a run.
/** The text a range covers. */
function covered(source: string, range: Range | undefined): string {
  const line = range && source.split("\n")[range.start.line];
  return line?.slice(range?.start.character, range?.end.character) ?? "";
}
for (const [name, filter, message, at] of [
  ["an undefined function", ". |\n  foo(1)", "foo/1 is not defined", "foo"],
  ["after letters of several bytes", '"é𝄞" | foo', "foo/0 is not defined", "foo"],
  ["after a minus sign", "-1 | foo", "foo/0 is not defined", "foo"],
  ["a syntax error", "{a: 1 b: 2}", "syntax error, unexpected IDENT", "b"],
  ["no filter", "# nothing", "Top-level program not given", ""],
  ["a module", 'import "a" as a; 1', "module not found: a", ""],
] as [string, string, string, string][]) {
  const live = (await lsp.diagnostics(open(lsp, filter), { timeoutMs: 60_000 })) as Diagnostic[];
  const { status, problems } = await produce(filter);
  expect(
    `${name}: the same message at the same place`,
    status === "error" &&
      [live[0], problems[0]].every(
        (d) => d?.message.startsWith(message) && (!at || covered(filter, d.range) === at),
      ),
    () => show({ live, status, problems }),
  );
}
{
  // The host puts a hidden setup and prelude before the reader's code (the framework's D49).
  const own = await produce("def f: 1;\n\n. |\n  foo", { firstLine: 2 });
  const hidden = await produce("def f: gone;\n\nf", { firstLine: 2 });
  expect(
    "line numbers count from the reader's code, and a hidden line is named",
    own.stderr.startsWith("jq: error: foo/0 is not defined at <top-level>, line 2, column 3:\n") &&
      own.problems[0]?.range.start.line === 3 &&
      hidden.stderr.startsWith(
        "jq: error: gone/0 is not defined at <setup>, line 1, column 8:\n",
      ) &&
      hidden.problems[0]?.range.start.line === 0,
    () => show([own, hidden]),
  );
}
{
  const live = (await lsp.diagnostics(open(lsp, ". * $factor"), {
    timeoutMs: 60_000,
  })) as Diagnostic[];
  expect(
    "a variable the arguments may define is a warning",
    live.length === 1 && live[0]?.severity === 2 && live[0].message.includes("--arg factor"),
    () => show(live),
  );
}
{
  const source = 'def add2($n; f): . + $n + f;\n. as {a: $x} | "\\($x | add2(1; 2))" | @csv';
  const uri = open(lsp, source);
  const ask = async (method: string, line: number, character: number) => {
    const answer = await lsp.request(`textDocument/${method}`, {
      textDocument: { uri },
      position: { line, character },
    });
    return JSON.stringify(answer);
  };
  const key = open(lsp, "{map: 1}");
  const onKey = await lsp.request("textDocument/hover", {
    textDocument: { uri: key },
    position: { line: 0, character: 2 },
  });
  expect("no hover on a key", !onKey, () => show(onKey));
  const [own, format, variable, nothing] = [
    await ask("hover", 1, 25),
    await ask("hover", 1, 41),
    await ask("definition", 1, 19),
    await ask("completion", 1, 16),
  ];
  expect("hover on the filter's own function", own.includes("def add2($n; f):"), () => own);
  expect("hover on a format", format.includes("CSV"), () => format);
  expect("the definition of a variable", variable.includes('"character":9'), () => variable);
  expect("no completion in a string", !nothing.includes("label"), () => nothing);
}

// The host's time limit ends the filter, and the kit's copy of the worker with it.
{
  const shown: Item[] = [];
  const ended = await run
    .produce(
      {
        output: "run",
        textDocument: { uri: open(run, "1, 2, last(repeat(3))") },
        trigger: "run",
      },
      { timeoutMs: 5_000, onItems: (items) => shown.push(...items) },
    )
    .then(
      ({ status }) => status,
      (error: { code?: string }) => error.code ?? String(error),
    );
  const text = shown.map((i) => (i.data as { text: string }).text).join("");
  const plain = parseAnsi(text)
    .map((part) => part.text)
    .join("");
  expect(
    "what a filter printed before it computes for ever is shown",
    ended === "timeout" && plain === "1\n2\n",
    () => `${ended} ${JSON.stringify(plain)}`,
  );
}

if (!existsSync(join(dir, "jq.LICENSE.txt"))) throw new Error("the package has no jq.LICENSE.txt");

lsp.close();
run.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
