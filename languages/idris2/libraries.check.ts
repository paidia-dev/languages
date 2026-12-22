/**
 * Checks that a document can use what a site adds to `engines.idris2`, in a run and in the
 * editor: published libraries, which bring what they depend on (`libraries`, here LSP-lib and
 * `network`), and modules of its own (`sources`, here ./fixtures). Run by the `idris2-libraries` check, under Node.js:
 *
 *   node languages/idris2/libraries.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: libraries.check.ts <package-dir>");

const TEXT = `module Main

import Data.String.Parser
import Data.URI
import Greeting
import Network.Socket.Data
import Shapes.Square

main : IO ()
main = do
  putStrLn (greeting "world")
  putStrLn (named 3)
  printLn (area 3)
  printLn (path . fst <$> parse uriParser "https://example.org/a/b")
  printLn (parseIPv4 "127.0.0.1")
`;

// An example needs a library that this engine was not asked for.
const { examples } = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
assert.ok(!JSON.stringify(examples).includes("door"));
assert.ok(!existsSync(join(dir, "examples/door.idr")));

const outputs = await startPackage(dir, { roles: ["outputs"] });
const { status, items } = await outputs.produce({
  output: "run",
  textDocument: { uri: outputs.open(TEXT) },
  trigger: "run",
});
assert.deepEqual(
  { status, text: items.map(({ data }) => (data as { text?: string }).text ?? data).join("") },
  { status: "ok", text: 'Hello, world!\nHello, square of 3!\n9\nRight "/a/b"\n127.0.0.1\n' },
);
await outputs.close();

const editor = await startPackage(dir, { roles: ["lsp"] });
const textDocument = { uri: editor.open(TEXT) };
const lines = TEXT.split("\n");
const position = (word: string) => {
  const line = lines.findLastIndex((line) => line.includes(word));
  return { line, character: (lines[line] ?? "").indexOf(word) + 1 };
};
for (const [word, type] of [
  ["area", /area : /],
  ["uriParser", /uriParser : /],
] as const) {
  const hover = await editor.request("textDocument/hover", {
    textDocument,
    position: position(word),
  });
  assert.match(JSON.stringify(hover), type);
  const completion = await editor.request("textDocument/completion", {
    textDocument,
    position: position(word),
  });
  assert.ok(JSON.stringify(completion).includes(`"${word}"`), `${word} is not offered`);
}
await editor.close();
