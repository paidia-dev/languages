/**
 * Runs the Koka package's examples through its compiler worker, under Node.js
 * in the world the sandbox frame gives it (the conformance kit's host), and
 * compares each with its `.expected` file. Run by the `koka-examples` check:
 *
 *   node languages/koka/check.ts <package-dir> <examples-dir>
 *
 * Every `<name>.kk` of the examples directory runs twice (a second run shows
 * that runs do not affect each other). A program that compiles prints its
 * text, which must equal `<name>.expected`. A name ending in `error` must
 * fail to compile instead: its `.expected` lists the diagnostics, one per
 * line, as `line:column severity: first line of the message`. (The
 * conformance kit takes only examples that run, so these are checked here.)
 * An example with a `<name>.diagnostics` file also has its diagnostics (any
 * severity, same format) compared, and one with a `<name>.compile` file has the
 * `compile` output's text compared (the compiler's own rendering of its messages).
 * The fixed programs after that cover warnings, an exception the program does
 * not handle, and a program without `main`, and the language server's
 * diagnostics for a `fip` function that is not one.
 *
 * With a third argument, the verdicts directory: every `<name>.kk` in it runs
 * and is compared with `<name>.native`, what native Koka 3.2.9 made of it
 * (`ok` or `error` on the first line, then the program's output). A name in
 * KNOWN_DIFFERENCES differs on purpose: it must still differ from native, so
 * that a fix is noticed, and equal `<name>.expected`.
 */
import { access, readdir, readFile } from "node:fs/promises";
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

const [dir, examples, verdicts] = process.argv.slice(2);
if (!dir || !examples)
  throw new Error("usage: check.ts <package-dir> <examples-dir> [<verdicts-dir>]");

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

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

let count = 0;
async function run(code: string, output = "run"): Promise<Run> {
  const uri = `playground:///check/p${++count}.kk`;
  client.notify("textDocument/didOpen", {
    textDocument: { uri, languageId: "koka", version: 1, text: code },
  });
  const pending = client.request<ProduceResult>(
    METHODS.produce,
    { output, textDocument: { uri }, trigger: output === "run" ? "run" : "demand" },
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
  const plain = items.filter((i) => i.kind === "text/plain").map((i) => i.data as string);
  return {
    status: result.status,
    text: output === "run" ? printedText(items) : plain.join(""),
    diagnostics,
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

const names = (await readdir(examples)).filter((f) => f.endsWith(".kk")).map((f) => f.slice(0, -3));
for (const name of names.sort()) {
  const code = await readFile(join(examples, `${name}.kk`), "utf8");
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
  if (await exists(join(examples, `${name}.diagnostics`))) {
    const wanted = await readFile(join(examples, `${name}.diagnostics`), "utf8");
    const got = await run(code);
    expect(
      `examples/${name} diagnostics`,
      `${got.diagnostics.join("\n")}\n` === wanted,
      () => `got ${JSON.stringify(got.diagnostics)}, expected ${JSON.stringify(wanted)}`,
    );
  }
  if (await exists(join(examples, `${name}.compile`))) {
    const wanted = await readFile(join(examples, `${name}.compile`), "utf8");
    const got = await run(code, "compile");
    expect(
      `examples/${name} compile output`,
      got.text === wanted && got.status === (fails ? "error" : "ok"),
      () =>
        `status ${got.status}, got ${JSON.stringify(got.text)}, expected ${JSON.stringify(wanted)}`,
    );
  }
}

{
  const got = await run('fun main()\n  val x = 1\n  println("unused")\n');
  expect(
    "a program that compiles, with no message",
    got.status === "ok" && got.text === "unused\n",
    () => JSON.stringify(got),
  );
}
{
  const got = await run('fun main()\n  println("before")\n  throw("boom")\n  println("after")\n');
  expect(
    "an exception the program does not handle",
    got.text.startsWith("before\n") && got.text.includes("boom") && !got.text.includes("after"),
    () => JSON.stringify(got),
  );
}
{
  const got = await run('fun hello()\n  println("hi")\n');
  expect("a program without main", got.status === "error" && got.diagnostics.length > 0, () =>
    JSON.stringify(got),
  );
}

// The language server: the `fip` warnings while typing, with the compiler's text.
{
  const lspVariant = manifest.workers.find((w) => w.serves.includes("lsp"))?.variants[0];
  if (!lspVariant) throw new Error("the package has no worker serving lsp");
  const server = startNodeWorker(dir, lspVariant);
  await server.ready;
  const lsp = new Client(server.channel);
  await lsp.request(
    "initialize",
    { processId: null, rootUri: null, capabilities: {} },
    { timeoutMs: 120_000 },
  ).result;
  lsp.notify("initialized", {});
  const code = await readFile(join(examples, "fip-warning.kk"), "utf8");
  const uri = "playground:///check/lsp.kk";
  const published = new Promise<{ message: string; severity: number }[]>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("no diagnostics published")), 120_000);
    lsp.onNotification("textDocument/publishDiagnostics", (p) => {
      const params = p as { uri?: string; diagnostics?: { message: string; severity: number }[] };
      if (params.uri !== uri) return;
      clearTimeout(timer);
      resolve(params.diagnostics ?? []);
    });
  });
  lsp.notify("textDocument/didOpen", {
    textDocument: { uri, languageId: "koka", version: 1, text: code },
  });
  const got = await published;
  const fip = got.filter((d) => d.message.includes("fip fun stutter"));
  expect(
    "the language server reports the fip warnings",
    fip.length === 2 && fip.every((d) => d.severity === 2),
    () => JSON.stringify(got),
  );
  await server.terminate();
}

// Verdicts against native Koka's.
if (verdicts) {
  /** Programs on which the JavaScript backend (D23, D59) differs from the C backend, and why. */
  const KNOWN_DIFFERENCES: Record<string, string> = {
    "rbtree-fbip": "a self tail call reads a parameter after assigning it; the run refuses",
    interleave: "the same, in a call that swaps its lists; native prints [1,2,3,4,5,6]",
    "swap-loop": "the same; unchecked, the JavaScript prints (2,2) where native prints (2,1)",
  };
  for (const name of (await readdir(verdicts))
    .filter((f) => f.endsWith(".kk"))
    .map((f) => f.slice(0, -3))
    .sort()) {
    const code = await readFile(join(verdicts, `${name}.kk`), "utf8");
    const native = await readFile(join(verdicts, `${name}.native`), "utf8");
    const got = await run(code);
    const verdict = `${got.status === "ok" ? "ok" : "error"}\n${got.status === "ok" ? got.text : ""}`;
    const nativeVerdict = native.startsWith("error") ? "error\n" : native;
    const known = KNOWN_DIFFERENCES[name];
    if (known === undefined)
      expect(
        `verdicts/${name} as native Koka`,
        verdict === nativeVerdict,
        () => `got ${JSON.stringify(verdict)}, native ${JSON.stringify(nativeVerdict)}`,
      );
    else {
      const expected = await readFile(join(verdicts, `${name}.expected`), "utf8");
      expect(
        `verdicts/${name} differs from native Koka (${known})`,
        verdict !== nativeVerdict && verdict === expected,
        () => `got ${JSON.stringify(verdict)}`,
      );
    }
  }
}

await worker.terminate();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
