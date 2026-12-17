/**
 * Checks that the reader's input reaches a Prolog program: the `run` output
 * takes `stdin` and `argv`, and the program reads the first with `read/1`,
 * the second from the flag `argv`. Run by the `prolog-input`
 * check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/prolog/input.check.ts <package-dir>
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
  const uri = "playground:///check/input.pl";
  client.notify("textDocument/didOpen", {
    textDocument: { uri, languageId: "prolog", version: 1, text },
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
  "a stdin term and arguments reach the program",
  () =>
    stdout(":- read(T), write(got(T)), nl.\n:- current_prolog_flag(argv, A), write(A), nl.\n", {
      stdin: "foo(bar).\nrest.\n",
      argv: ["two words", "it's"],
    }),
  "got(foo(bar))\n[swipl,two words,it's]\n",
);
await expect(
  "read_line_to_string reads the input a line at a time",
  () =>
    stdout(
      [
        ":- use_module(library(readutil)).",
        ":- read_line_to_string(user_input, A), read_line_to_string(user_input, B),",
        "   read_line_to_string(user_input, C), write([A, B, C]), nl.",
        "",
      ].join("\n"),
      { stdin: "a\nb\n" },
    ),
  "[a,b,end_of_file]\n",
);
await expect(
  "with no input the program reads the end of the input",
  () => stdout(":- read(T), write(T), nl.\n", {}),
  "end_of_file\n",
);

await worker.terminate();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
