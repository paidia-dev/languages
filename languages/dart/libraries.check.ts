/**
 * Checks a package built with a site's libraries, `package:collection` from pub.dev and
 * `package:shapes` of ./fixtures, in the run and in the editor. Run by the `dart-libraries` check,
 * under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/dart/libraries.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: libraries.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["lsp", "outputs"], variant: 0 });

const uri = "playground:///check/main.dart";
const text = [
  "import 'package:collection/collection.dart';",
  "import 'package:shapes/shapes.dart';",
  "",
  "void main() {",
  "  print([3, 1, 2].sorted((a, b) => a - b));",
  "  print(total([Square(2), Square(3)]));",
  "  Square(-1);",
  "}",
  "",
].join("\n");
pkg.open(text, { uri });

const result = await pkg.produce(
  { output: "run", textDocument: { uri }, trigger: "run" },
  { timeoutMs: 60_000 },
);
const printed = result.items
  .filter(({ kind }) => kind === "text/x-ansi")
  .map(({ data }) => (data as { text: string }).text)
  .join("");
assert.equal(
  printed,
  [
    "[1, 2, 3]",
    "13",
    "Unhandled exception:",
    "Invalid argument (side): is negative: -1",
    "#0      new Square (package:shapes/src/square.dart:7:19)",
    "#1      main (main.dart:7:3)",
    "",
  ].join("\n"),
);

assert.deepEqual(await pkg.diagnostics(uri), []);
const completions = (await pkg.request("textDocument/completion", {
  textDocument: { uri },
  position: { line: 5, character: 13 },
})) as { items: { label: string }[] };
assert.ok(completions.items.some(({ label }) => label.startsWith("total(")));
const hover = await pkg.request("textDocument/hover", {
  textDocument: { uri },
  position: { line: 5, character: 10 },
});
assert.match(JSON.stringify(hover), /The sum of the areas/);

const missing = "playground:///check/missing.dart";
pkg.open("import 'package:http/http.dart';\nvoid main() {}\n", { uri: missing });
const failed = await pkg.produce(
  { output: "run", textDocument: { uri: missing }, trigger: "run" },
  { timeoutMs: 60_000 },
);
assert.match(JSON.stringify(failed.items), /The packages here are collection, shapes\./);

console.log("the run and the editor know the site's libraries");
await pkg.close();
