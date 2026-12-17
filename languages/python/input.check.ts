/**
 * Checks that the reader's input reaches a Python program: the `run` output
 * takes `stdin` and `argv`, and the program reads the first with `input()`
 * and `sys.stdin`, the second from `sys.argv`. Run by the `python-input`
 * check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/python/input.check.ts <package-dir>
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
  const uri = "playground:///check/input.py";
  client.notify("textDocument/didOpen", {
    textDocument: { uri, languageId: "python", version: 1, text },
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
    stdout("import sys\nname = input()\nprint(name, sys.argv[1:])\n", {
      stdin: "Ada\n",
      argv: ["two words", "x"],
    }),
  "Ada ['two words', 'x']\n",
);
await expect(
  "sys.stdin reads every line, and sys.argv[0] is main.py",
  () =>
    stdout("import sys\nprint(sys.argv[0], [l.strip() for l in sys.stdin])\n", {
      stdin: "a\nb\n",
    }),
  "main.py ['a', 'b']\n",
);
await expect(
  "with no input the program sees an empty stdin and no arguments",
  () => stdout("import sys\nprint(repr(sys.stdin.read()), sys.argv)\n", {}),
  "'' ['main.py']\n",
);
await expect(
  "the next run does not see the last run's input",
  async () => {
    await stdout("pass\n", { stdin: "left over\n", argv: ["left"] });
    return stdout("import sys\nprint(repr(sys.stdin.read()), sys.argv)\n", {});
  },
  "'' ['main.py']\n",
);

await worker.terminate();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
