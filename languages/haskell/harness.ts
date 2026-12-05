/**
 * The Haskell package's compiler worker under Node.js, in the world the
 * sandbox frame gives it (the conformance kit's host), for the package's own
 * checks (`check.ts`, `packages.check.ts`): programs to run, and positions to
 * ask about.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { printedText } from "code-playgrounds/conformance";
import { startNodeWorker } from "code-playgrounds/conformance";
import { Client } from "code-playgrounds/conformance";
import {
  checkItem,
  type Item,
  type Manifest,
  METHODS,
  type ProduceResult,
} from "@code-playgrounds/protocol";

export interface Run {
  status: string;
  /** What the program printed. */
  text: string;
  /** The compile errors, one per line as `line:column severity: first line of the message`. */
  diagnostics: string[];
}

export interface Harness {
  /** Compile and run a program. */
  run(code: string): Promise<Run>;
  /** The Compile output's text (GHC's rendered messages), and its status. */
  compile(code: string): Promise<{ status: string; text: string }>;
  /** The diagnostics GHC gives while typing, as `line:column severity: first line`. */
  typecheck(code: string): Promise<string[]>;
  /** Hover's markdown at a position (0-based), or "". */
  hover(code: string, line: number, character: number): Promise<string>;
  /** The labels and details of the completion items at a position (0-based). */
  complete(
    code: string,
    line: number,
    character: number,
  ): Promise<{ label: string; detail?: string }[]>;
  terminate(): Promise<void>;
}

interface PublishedDiagnostic {
  range: { start: { line: number; character: number } };
  severity?: number;
  message: string;
}

function describe(d: PublishedDiagnostic): string {
  return `${d.range.start.line + 1}:${d.range.start.character + 1} ${d.severity === 1 ? "error" : "warning"}: ${d.message.split("\n")[0]}`;
}

export async function openPackage(dir: string): Promise<Harness> {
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
  const published = new Map<string, ((d: PublishedDiagnostic[]) => void)[]>();
  client.onNotification("textDocument/publishDiagnostics", (p) => {
    const params = p as { uri: string; diagnostics: PublishedDiagnostic[] };
    for (const waiting of published.get(params.uri) ?? []) waiting(params.diagnostics);
    published.delete(params.uri);
  });
  await client.request(
    "initialize",
    { processId: null, rootUri: null, capabilities: {} },
    { timeoutMs: 120_000 },
  ).result;

  let count = 0;
  const open = (code: string) => {
    const uri = `playground:///check/p${++count}.hs`;
    return {
      uri,
      open: () =>
        client.notify("textDocument/didOpen", {
          textDocument: { uri, languageId: "haskell", version: 1, text: code },
        }),
    };
  };

  return {
    async run(code) {
      const doc = open(code);
      doc.open();
      const pending = client.request<ProduceResult>(
        METHODS.produce,
        { output: "run", textDocument: { uri: doc.uri }, trigger: "run" },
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
        .flatMap((i) => i.data as PublishedDiagnostic[])
        .map(describe);
      return { status: result.status, text: printedText(items), diagnostics };
    },
    async compile(code) {
      const doc = open(code);
      doc.open();
      const result = await client.request<ProduceResult>(
        METHODS.produce,
        { output: "compile", textDocument: { uri: doc.uri }, trigger: "demand" },
        { timeoutMs: 120_000 },
      ).result;
      const text = (result.items ?? [])
        .map((raw) => checkItem(raw))
        .filter((i): i is Item => typeof i !== "string" && i.kind === "text/plain")
        .map((i) => String(i.data))
        .join("");
      return { status: result.status, text };
    },
    async typecheck(code) {
      const doc = open(code);
      const arrived = new Promise<PublishedDiagnostic[]>((resolve) => {
        published.set(doc.uri, [...(published.get(doc.uri) ?? []), resolve]);
      });
      doc.open();
      return (await arrived).map(describe);
    },
    async hover(code, line, character) {
      const doc = open(code);
      doc.open();
      const answer = await client.request<{ contents?: unknown } | null>(
        "textDocument/hover",
        { textDocument: { uri: doc.uri }, position: { line, character } },
        { timeoutMs: 120_000 },
      ).result;
      const contents = answer?.contents;
      if (typeof contents === "string") return contents;
      const value = (contents as { value?: unknown } | undefined)?.value;
      return typeof value === "string" ? value : "";
    },
    async complete(code, line, character) {
      const doc = open(code);
      doc.open();
      const answer = await client.request<unknown>(
        "textDocument/completion",
        { textDocument: { uri: doc.uri }, position: { line, character } },
        { timeoutMs: 120_000 },
      ).result;
      const items = Array.isArray(answer)
        ? answer
        : ((answer as { items?: unknown[] } | null)?.items ?? []);
      return items as { label: string; detail?: string }[];
    },
    terminate: () => worker.terminate(),
  };
}
