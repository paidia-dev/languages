/**
 * What the OCaml and OxCaml packages' behaviour checks share: a session on a
 * built package, in one toplevel variant, under Node. It opens documents and
 * asks for their outputs through the protocol, as the host does.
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

export type Context = { name: string; text: string; role: "prelude" | "setup" | "tests" }[];

/** The built package in `dir`, as its manifest and path. */
export async function loadPackage(dir: string | undefined, script: string) {
  if (!dir) {
    console.error(`usage: ${script} <package-dir>`);
    process.exit(2);
  }
  const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as Manifest;
  return { packageDir: dir, manifest };
}

/** Runs `f` and prints its outcome; a failure is added to `failures`. */
export function checker(failures: string[]) {
  return async (name: string, f: () => Promise<void>) => {
    try {
      await f();
      console.log(`ok   ${name}`);
    } catch (error) {
      failures.push(name);
      console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
}

/** A session on the package with the toplevel variant `variantIndex` (the last one if fewer). */
export async function session(packageDir: string, manifest: Manifest, variantIndex: number) {
  const started = manifest.workers.map((worker) => ({
    worker,
    node: startNodeWorker(
      packageDir,
      worker.variants[Math.min(variantIndex, worker.variants.length - 1)] as Variant,
    ),
  }));
  await Promise.all(started.map((s) => s.node.ready));
  const router = new Router(
    started.map((s) => ({ id: s.worker.id, serves: s.worker.serves, channel: s.node.channel })),
  );
  const client = new Client(router);
  const initialized = await client.request<{ capabilities: Record<string, unknown> }>(
    "initialize",
    {
      processId: null,
      rootUri: null,
      capabilities: { experimental: { playground: { version: 1, kinds: [] } } },
    },
    { timeoutMs: 60_000 },
  ).result;
  client.notify("initialized", {});
  const streamed = new Map<string | number, Item[]>();
  client.onNotification(METHODS.items, (p) => {
    const { request, items } = p as { request: string | number; items: unknown[] };
    const list = streamed.get(request) ?? [];
    for (const raw of items) {
      const item = checkItem(raw);
      assert.ok(typeof item !== "string", `a malformed item: ${String(item)}`);
      list.push(item as Item);
    }
    streamed.set(request, list);
  });
  const diagnostics = new Map<
    string,
    Promise<{ range: unknown; severity: number; message: string }[]>
  >();
  let counter = 0;
  const open = (text: string) => {
    const uri = `playground:///behaviour/doc${++counter}.ml`;
    const waiting = new Promise<{ range: unknown; severity: number; message: string }[]>(
      (resolve) => {
        const off = client.onNotification("textDocument/publishDiagnostics", (p) => {
          const params = p as { uri: string; diagnostics: never[] };
          if (params.uri !== uri) return;
          off();
          resolve(params.diagnostics);
        });
      },
    );
    diagnostics.set(uri, waiting);
    client.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "ocaml", version: 1, text },
    });
    return uri;
  };
  const produce = async (output: string, text: string, context?: Context, firstLine?: number) => {
    const uri = open(text);
    const pending = client.request<ProduceResult>(
      METHODS.produce,
      {
        output,
        textDocument: { uri },
        trigger: output === "run" ? "run" : "demand",
        ...(context ? { context } : {}),
        ...(firstLine ? { firstLine } : {}),
      },
      { timeoutMs: 60_000 },
    );
    const result = await pending.result;
    const items = [...(streamed.get(pending.id) ?? []), ...((result.items ?? []) as Item[])];
    return { status: result.status, items };
  };
  const text = (items: Item[]) =>
    items
      .map((i) =>
        i.kind === "text/x-ansi" || i.kind === "application/vnd.playground.code+json"
          ? (i.data as { text: string }).text
          : "",
      )
      .join("");
  const diagnosticsItem = (items: Item[]) =>
    items.find((i) => i.kind === "application/vnd.playground.diagnostics+json")?.data as
      | {
          range: {
            start: { line: number; character: number };
            end: { line: number; character: number };
          };
          severity: number;
          message: string;
        }[]
      | undefined;
  const verdicts = (items: Item[]) =>
    items.find((i) => i.kind === "application/vnd.playground.verdicts+json")?.data as
      | { name: string; ok: boolean; message?: string }[]
      | undefined;
  return {
    produce,
    open,
    client,
    /** What the servers' `initialize` answered. */
    capabilities: initialized.capabilities,
    text,
    diagnosticsItem,
    verdicts,
    published: (uri: string) =>
      diagnostics.get(uri) as Promise<
        {
          severity: number;
          message: string;
          range: { start: { line: number; character: number } };
        }[]
      >,
    close: async () => {
      client.close();
      router.close();
      await Promise.all(started.map((s) => s.node.terminate()));
    },
  };
}
