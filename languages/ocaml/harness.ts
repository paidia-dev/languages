/**
 * What the OCaml and OxCaml packages' behaviour checks share: a session on a
 * built package, in one toplevel variant, under Node. It opens documents and
 * asks for their outputs through the protocol, as the host does.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";
import type { Item, Manifest } from "@paidia/protocol";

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
  const pkg = await startPackage(packageDir, {
    variant: Math.min(
      variantIndex,
      Math.max(...manifest.workers.map((w) => w.variants.length)) - 1,
    ),
  });
  let counter = 0;
  const open = (text: string) =>
    pkg.open(text, { uri: `playground:///behaviour/doc${++counter}.ml` });
  /** An output of a text whose first `firstLine` lines are the page's, checked with `tests`. */
  const produce = async (
    output: string,
    text: string,
    { firstLine = 0, tests }: { firstLine?: number; tests?: string } = {},
  ) => {
    const uri = open(text);
    return pkg.produce(
      {
        output,
        textDocument: { uri, text, firstLine },
        trigger: "run",
        ...(tests === undefined ? {} : { tests }),
      },
      { timeoutMs: 60_000 },
    );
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
      | { name: string; ok: boolean; message?: string; expected?: string; got?: string }[]
      | undefined;
  return {
    produce,
    open,
    /** A request to the servers, by its JSON-RPC method; its answer, unchecked. */
    request: pkg.request,
    notify: pkg.notify,
    /** What the servers' `initialize` answered. */
    capabilities: pkg.initialized.capabilities ?? {},
    text,
    diagnosticsItem,
    verdicts,
    published: (uri: string) =>
      pkg.diagnostics(uri, { timeoutMs: 120_000 }) as Promise<
        {
          severity: number;
          message: string;
          range: { start: { line: number; character: number } };
        }[]
      >,
    close: pkg.close,
  };
}
