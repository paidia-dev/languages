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
 * The fixed programs after that cover a warning, a runtime error, a program
 * without `main` and a missing import.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "code-playgrounds/conformance";
import { printedText } from "code-playgrounds/conformance";
import { startNodeWorker } from "code-playgrounds/conformance";
import {
  checkItem,
  type Item,
  type Manifest,
  METHODS,
  type ProduceResult,
} from "@code-playgrounds/protocol";

const [dir, examples] = process.argv.slice(2);
if (!dir || !examples) throw new Error("usage: check.ts <package-dir> <examples-dir>");

const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as Manifest;
const compiler = manifest.workers.find((w) => w.serves.includes("outputs"));
const variant = compiler?.variants[0];
if (!variant) throw new Error("the package has no worker serving outputs");

const worker = startNodeWorker(dir, variant);
await worker.ready;
const client = new Client(worker.channel);
const streamed = new Map<string | number, Item[]>();
client.onNotification(METHODS.items, (p) => {
  const params = p as { request: string | number; items: unknown[] };
  const list = streamed.get(params.request) ?? [];
  for (const raw of params.items) {
    const item = checkItem(raw);
    if (typeof item === "string") throw new Error(`a malformed item: ${item}`);
    list.push(item);
  }
  streamed.set(params.request, list);
});
await client.request(
  "initialize",
  { processId: null, rootUri: null, capabilities: {} },
  {
    timeoutMs: 120_000,
  },
).result;

interface Run {
  status: string;
  text: string;
  diagnostics: string[];
}

let count = 0;
async function run(code: string): Promise<Run> {
  const uri = `playground:///check/p${++count}.effekt`;
  client.notify("textDocument/didOpen", {
    textDocument: { uri, languageId: "effekt", version: 1, text: code },
  });
  const pending = client.request<ProduceResult>(
    METHODS.produce,
    { output: "run", textDocument: { uri }, trigger: "run" },
    { timeoutMs: 120_000 },
  );
  const result = await pending.result;
  const items = [...(streamed.get(pending.id) ?? [])];
  for (const raw of result.items ?? []) {
    const item = checkItem(raw);
    if (typeof item === "string") throw new Error(`a malformed item: ${item}`);
    items.push(item);
  }
  const diagnostics = items
    .filter((i) => i.kind === "application/vnd.playground.diagnostics+json")
    .flatMap(
      (i) =>
        i.data as {
          range: { start: { line: number; character: number } };
          severity: number;
          message: string;
        }[],
    )
    .map(
      (d) =>
        `${d.range.start.line + 1}:${d.range.start.character + 1} ${d.severity === 1 ? "error" : "warning"}: ${d.message.split("\n")[0]}`,
    );
  return { status: result.status, text: printedText(items), diagnostics };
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
    got.status === "ok" && got.text === "x\n" && got.diagnostics.some((d) => d.includes("warning")),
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
      got.text === "before\n" &&
      got.diagnostics.some((d) => d.includes("boom")),
    () => JSON.stringify(got),
  );
}
{
  const got = await run('def hello() = println("hi")\n');
  expect(
    "a program without main",
    got.status === "error" && got.diagnostics.some((d) => d.includes("main")),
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

await worker.terminate();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
