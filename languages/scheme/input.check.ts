/**
 * Checks that the reader's input reaches a Scheme program: the `run` output
 * takes `stdin` and `argv`, and the program reads the first with `read-line`,
 * the second from `(command-line)`. Run by the `scheme-input`
 * check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/scheme/input.check.ts <package-dir>
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Client, startNodeWorker } from "@paidia/core/conformance";
import { checkItem, type Item, type Manifest, METHODS, type ProduceResult } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as Manifest;
const variant = manifest.workers.find((w) => w.serves.includes("outputs"))?.variants[0];
if (!variant) throw new Error("the package has no worker serving outputs");
const worker = startNodeWorker(dir, variant);
await worker.ready;
const client = new Client(worker.channel);
await client.request(
  "initialize",
  { processId: null, rootUri: null, capabilities: {} },
  { timeoutMs: 120_000 },
).result;

const streamed = new Map<string | number, Item[]>();
client.onNotification(METHODS.items, (p) => {
  const params = p as { request?: string | number; items?: unknown[] };
  if (params.request === undefined) return;
  const list = streamed.get(params.request) ?? [];
  for (const raw of params.items ?? []) {
    const item = checkItem(raw);
    if (typeof item !== "string") list.push(item);
  }
  streamed.set(params.request, list);
});

/** What `text` prints on stdout, run with the reader's input. */
async function stdout(text: string, input: { stdin?: string; argv?: string[] }) {
  const uri = "playground:///check/input.scm";
  client.notify("textDocument/didOpen", {
    textDocument: { uri, languageId: "scheme", version: 1, text },
  });
  const pending = client.request<ProduceResult>(
    METHODS.produce,
    { output: "run", textDocument: { uri }, trigger: "run", ...input },
    { timeoutMs: 60_000 },
  );
  const result = await pending.result;
  const items = [...(streamed.get(pending.id) ?? [])];
  for (const raw of result.items ?? []) {
    const item = checkItem(raw);
    if (typeof item !== "string") items.push(item);
  }
  client.notify("textDocument/didClose", { textDocument: { uri } });
  const printed = items
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => (i.data as { stream: string; text: string }).text)
    .join("");
  return { status: result.status, printed };
}

let failed = 0;
async function expect(
  name: string,
  run: () => Promise<{ status: string; printed: string }>,
  want: string,
) {
  const { status, printed } = await run();
  if (status === "ok" && printed === want) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(
      `FAIL ${name}: ${status} ${JSON.stringify(printed)}, wanted ${JSON.stringify(want)}`,
    );
  }
}

await expect(
  "a stdin line and an argument reach the program",
  () =>
    stdout("(define name (read-line))\n(write (list name (cdr (command-line))))\n", {
      stdin: "Ada\nrest\n",
      argv: ["two words", 'q"x'],
    }),
  '("Ada" ("two words" "q\\"x"))',
);
await expect(
  "the input is read to its end, a line at a time",
  () =>
    stdout(
      [
        "(define (lines acc)",
        "  (let ((l (read-line)))",
        "    (if (eof-object? l) (reverse acc) (lines (cons l acc)))))",
        "(write (lines '()))",
        "",
      ].join("\n"),
      { stdin: "a\nb\n" },
    ),
  '("a" "b")',
);
await expect(
  "with no input the program sees the end of the input and the program's name only",
  () => stdout("(write (list (eof-object? (read-line)) (command-line)))\n", {}),
  '(#t ("main.scm"))',
);

await worker.terminate();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
