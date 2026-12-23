/**
 * A package built with a local dune library (the engine's `sources`,
 * the framework's docs/plan.md D25, D70), in both toplevel variants under Node: a program that
 * calls the library runs, in a session too (docs/plan.md L66), and Merlin knows its types. Nix's
 * `oxcaml-sources` runs it on fixtures/greeting:
 *
 *   node languages/oxcaml/sources.check.ts <built package>
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";
import type { Manifest } from "@paidia/protocol";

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
  const pkg = await startPackage(packageDir, {
    variant: Math.min(variant, Math.max(...manifest.workers.map((w) => w.variants.length)) - 1),
  });
  const run = async (code: string, name: string, session?: string) => {
    const uri = pkg.open(code, { uri: `playground:///sources/${name}.ml` });
    const { status, items } = await pkg.produce(
      { output: "run", textDocument: { uri }, trigger: "run", ...(session ? { session } : {}) },
      { timeoutMs: 60_000 },
    );
    const printed = items
      .map((i) => (i.kind === "text/x-ansi" ? (i.data as { text: string }).text : ""))
      .join("");
    assert.equal(status, "ok", printed);
    return { uri, printed };
  };

  const { uri, printed } = await run(PROGRAM, "main");
  assert.match(printed, /hello, x \/ thank you, y/);

  await run("open Greeting\nlet polite = Polite.thanks", "first", "nb");
  const next = await run('print_endline (hello "x" ^ " / " ^ polite "y")', "second", "nb");
  assert.match(next.printed, /hello, x \/ thank you, y/);

  const hover = await pkg.request(
    "textDocument/hover",
    { textDocument: { uri }, position: { line: 0, character: PROGRAM.indexOf("hello") + 1 } },
    { timeoutMs: 60_000 },
  );
  assert.match(JSON.stringify(hover), /string -> string/);

  await pkg.close();
  console.log(`ok   variant ${variant}: runs, also in a session, and hovers with a local library`);
}
process.exit(0);
