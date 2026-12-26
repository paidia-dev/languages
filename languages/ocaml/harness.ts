/**
 * What the OCaml and OxCaml packages' behaviour checks share: a session on a
 * built package, in one toplevel variant, under Node. It opens documents and
 * asks for their outputs through the protocol, as the host does.
 */
import assert from "node:assert/strict";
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

/**
 * Each run's `Scanf` reads that run's input from its start, whatever the runs before read or left: the
 * library keeps a buffer and an end of its own, for as long as the toplevel lives.
 */
export async function checkScanf({ produce, text }: Awaited<ReturnType<typeof session>>) {
  const sum = 'let () = Scanf.scanf " %d %d" (fun a b -> print_int (a + b))\n';
  const all =
    "let () =\n  let rec go () =\n" +
    '    match Scanf.scanf " %d" Fun.id with\n' +
    '    | n -> Printf.printf "%d," n; go ()\n    | exception End_of_file -> print_string "end"\n' +
    "  in\n  go ()\n";
  const one = 'let () = Scanf.scanf " %d" print_int\n';
  const fails =
    'let () = try Scanf.scanf " %d" print_int with Scanf.Scan_failure said -> print_string said\n';
  const shown: string[] = [];
  for (const [program, stdin] of [
    [sum, "3 4\n5\n6\n"],
    [sum, "10 20"],
    [all, "1 2 3"],
    [sum, "10 20"],
    [one],
    [one, "42"],
    // A failure tells how many characters were read.
    [fails, "x"],
    [fails, "x"],
  ] as const) {
    const run = await produce("run", program, stdin === undefined ? {} : { stdin });
    shown.push(text(run.items));
  }
  const failed = "scanf: bad input at char number 0: character 'x' is not a decimal digit";
  assert.deepEqual(shown, [
    "7",
    "30",
    "1,2,3,end",
    "30",
    "The program runs without input.\nException: End_of_file.",
    "42",
    failed,
    failed,
  ]);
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
    {
      firstLine = 0,
      ...given
    }: { firstLine?: number; tests?: string; stdin?: string; argv?: string[] } = {},
  ) => {
    const uri = open(text);
    return pkg.produce(
      {
        output,
        textDocument: { uri, text, firstLine },
        trigger: "run",
        ...given,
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
