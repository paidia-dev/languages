/**
 * Checks a package built with a site's libraries, `<flake-utils>` from GitHub and `<greetings>` of
 * ./libraries, in the run. The editor shows no name of any library, as nil does not follow a search
 * path; it must take the expression as it is. Run by the `nix-libraries` check, under Node.js in the
 * world the sandbox frame gives a worker:
 *
 *   node languages/nix/libraries.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { stripVTControlCharacters } from "node:util";
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: libraries.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["lsp", "outputs"], variant: 0 });

const uri = "playground:///check/main.nix";
pkg.open(
  `let
  utils = import <flake-utils>;
  inherit (import <greetings>) greet;
  lib = import <nixpkgs/lib>;
in
{
  greeting = greet "Ada";
  systems = lib.length utils.defaultSystems;
  each = utils.eachSystem [ "x86_64-linux" ] (system: { packages.name = system; });
}
`,
  { uri },
);
const result = await pkg.produce(
  { output: "json", textDocument: { uri }, trigger: "run" },
  { timeoutMs: 60_000 },
);
const texts = result.items.map(({ data }) => (data as { text: string }).text);
assert.equal(result.status, "ok", stripVTControlCharacters(texts.join("")));
assert.deepEqual(JSON.parse(texts[0] ?? ""), {
  greeting: "Hello, Ada!",
  systems: 4,
  each: { packages: { "x86_64-linux": { name: "x86_64-linux" } } },
});
assert.deepEqual(await pkg.diagnostics(uri), []);

console.log("the published library and the site's own are found in the run");
await pkg.close();
process.exit(0);
