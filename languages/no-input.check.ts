/**
 * Checks that a run says once that it has no input (`withoutInput` of ./ended.ts), in each language that
 * takes an input text and cannot ask the reader for a line: its example that reads the input is run
 * without a text, and with the example's own. Run by `checks.no-input`:
 *
 *   node languages/no-input.check.ts <package-dir>…
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Manifest } from "@paidia/protocol";
import { startPackage } from "@paidia/core/conformance";

let failed = false;
for (const dir of process.argv.slice(2)) {
  const read = (path: string) => readFileSync(join(dir, path), "utf8");
  const { id, examples = [] } = JSON.parse(read("manifest.json")) as Manifest;
  const example = examples.find(({ stdin }) => stdin !== undefined);
  if (!example?.stdin) throw new Error(`${id}: no example has an input text`);
  const input = typeof example.stdin === "string" ? example.stdin : example.stdin.path;
  const pkg = await startPackage(dir, { roles: ["outputs"] });
  /** What the run says of its input, a line for each time. */
  const said = async (input: { stdin?: string }) => {
    const uri = pkg.open(read(example.path));
    const { items } = await pkg.produce(
      { output: "run", textDocument: { uri }, trigger: "run", ...input },
      { timeoutMs: 120_000 },
    );
    return items
      .filter((item) => item.id === "no-input")
      .map((item) => (item.data as { text: string }).text)
      .join("");
  };
  const found = [await said({}), await said({ stdin: "" }), await said({ stdin: read(input) })];
  const wanted = ["The program runs without input.\n", "The program runs without input.\n", ""];
  const right = JSON.stringify(found) === JSON.stringify(wanted);
  failed ||= !right;
  console.log(right ? `ok   ${id}` : `FAIL ${id}: ${JSON.stringify(found)}`);
  await pkg.close();
}
process.exit(failed ? 1 : 0);
