/**
 * Checks that the reader's input reaches a Lua program: the `run` output
 * takes `stdin` and `argv`, and the program reads the first with `io.read`,
 * `io.lines` and `io.stdin`, the second from `arg`. Run by the `lua-input`
 * check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/lua/input.check.ts <package-dir>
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
  const uri = "playground:///check/input.lua";
  client.notify("textDocument/didOpen", {
    textDocument: { uri, languageId: "lua", version: 1, text },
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
    stdout("local name = io.read()\nprint(name, arg[1], arg[2], #arg)\n", {
      stdin: "Ada\n",
      argv: ["two words", "x"],
    }),
  "Ada\ttwo words\tx\t2\n",
);
await expect(
  "io.read takes Lua's formats, io.lines and io.stdin:lines read the rest",
  () =>
    stdout(
      [
        'local n, m = io.read("n", "n")',
        "local line = io.read()",
        "local first = io.read('L')",
        "local rest = {}",
        "for l in io.lines() do rest[#rest + 1] = l end",
        "print(n + m, line == '', first, table.concat(rest, '|'), io.read(), io.read('a'))",
        "",
      ].join("\n"),
      { stdin: "3 4.5\nfirst\nb\nc\n" },
    ),
  "7.5\ttrue\tfirst\n\tb|c\tnil\t\n",
);
await expect(
  "with no input the program sees an empty stdin and no arguments",
  () => stdout("print(io.read(), io.read('a'), #arg, arg[0])\n", {}),
  "nil\t\t0\tmain.lua\n",
);
await expect(
  "the next run does not see the last run's input",
  async () => {
    await stdout("print(io.read())\n", { stdin: "left over\n", argv: ["left"] });
    return stdout("print(io.read(), arg[1])\n", {});
  },
  "nil\tnil\n",
);

await worker.terminate();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
