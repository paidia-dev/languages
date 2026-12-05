/**
 * A package built with a local dune library (the engine's `sources`,
 * the framework's docs/plan.md D25, D70), in both toplevel variants under Node: a program that
 * calls the library runs, and Merlin knows its types. Nix's `oxcaml-sources`
 * runs it on fixtures/greeting:
 *
 *   node languages/oxcaml/sources.check.ts <built package>
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { startNodeWorker } from "code-playgrounds/conformance";
import { Router } from "code-playgrounds/conformance";
import { Client } from "code-playgrounds/conformance";
import {
  checkItem,
  type Item,
  type Manifest,
  METHODS,
  type ProduceResult,
  type Variant,
} from "@code-playgrounds/protocol";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: sources.check.ts <package-dir>");
  process.exit(2);
}
const packageDir: string = dir;
const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as Manifest;
const PROGRAM =
  'let () = print_endline (Greeting.hello "x" ^ " / " ^ Greeting.Polite.thanks "y")\n';

for (const variant of [0, 1]) {
  const started = manifest.workers.map((worker) => ({
    worker,
    node: startNodeWorker(
      packageDir,
      worker.variants[Math.min(variant, worker.variants.length - 1)] as Variant,
    ),
  }));
  await Promise.all(started.map((s) => s.node.ready));
  const client = new Client(
    new Router(
      started.map((s) => ({ id: s.worker.id, serves: s.worker.serves, channel: s.node.channel })),
    ),
  );
  await client.request(
    "initialize",
    { processId: null, rootUri: null, capabilities: {} },
    { timeoutMs: 60_000 },
  ).result;
  client.notify("initialized", {});
  const streamed: Item[] = [];
  client.onNotification(METHODS.items, (p) => {
    for (const raw of (p as { items: unknown[] }).items) {
      const item = checkItem(raw);
      if (typeof item !== "string") streamed.push(item);
    }
  });
  const uri = "playground:///sources/main.ml";
  client.notify("textDocument/didOpen", {
    textDocument: { uri, languageId: "oxcaml", version: 1, text: PROGRAM },
  });

  const result = await client.request<ProduceResult>(
    METHODS.produce,
    { output: "run", textDocument: { uri }, trigger: "run" },
    { timeoutMs: 60_000 },
  ).result;
  const printed = [...streamed, ...((result.items ?? []) as Item[])]
    .map((i) => (i.kind === "text/x-ansi" ? (i.data as { text: string }).text : ""))
    .join("");
  assert.equal(result.status, "ok", printed);
  assert.match(printed, /hello, x \/ thank you, y/);

  const hover = await client.request<{ contents: { value: string } } | null>(
    "textDocument/hover",
    { textDocument: { uri }, position: { line: 0, character: PROGRAM.indexOf("hello") + 1 } },
    { timeoutMs: 60_000 },
  ).result;
  assert.match(JSON.stringify(hover), /string -> string/);

  for (const s of started) await s.node.terminate();
  console.log(`ok   variant ${variant}: runs and hovers with a local library`);
}
process.exit(0);
