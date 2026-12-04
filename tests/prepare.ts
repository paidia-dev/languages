/**
 * Builds what the e2e tests serve, into `.cache/e2e` (or the given
 * directory): the built playgrounds directory at its root (the frames, the
 * element, every language package, `index.json`, `headers.json`), the
 * framework's harness page (`index.html` and `harness.js`), and the two small
 * pages the specs of scopes and of chat items load.
 *
 * Two environment variables name what Nix built (`nix build .#playgrounds`,
 * `nix build .#test-harness`; the dev shell's `e2e` sets them):
 *
 *   PLAYGROUNDS_DIR  the playgrounds directory (`lib.mkPlaygrounds`)
 *   E2E_HARNESS      the framework's `packages.test-harness`
 *
 *   node tests/prepare.ts [out]
 */
import { execFileSync } from "node:child_process";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const out = process.argv[2] ?? join(root, ".cache", "e2e");
const playgrounds = process.env["PLAYGROUNDS_DIR"];
const harness = process.env["E2E_HARNESS"];
if (!playgrounds || !harness) {
  throw new Error("PLAYGROUNDS_DIR and E2E_HARNESS name the built directory and the harness");
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
// Store files are read-only; a later prepare removes this directory.
await cp(playgrounds, out, { recursive: true, dereference: true });
await cp(harness, out, { recursive: true, dereference: true });
execFileSync("chmod", ["-R", "u+w", out]);

const page = (title: string, body: string[], head: string[] = []) =>
  [
    "<!doctype html>",
    '<html lang="en">',
    `<head><meta charset="utf-8"><title>${title}</title>`,
    ...head,
    '<script type="module" src="/element/code-playground.js"></script></head>',
    "<body><main>",
    ...body,
    "</main></body>",
    "</html>",
    "",
  ].join("\n");

// Scopes: playgrounds share an engine only within one (the framework's D63).
await writeFile(
  join(out, "scope.html"),
  page("Playgrounds scope test", [
    '<code-playground id="a" language="javascript" base="/" scope="a">',
    '  Object.prototype.leak = "seen"; console.log("set");',
    "</code-playground>",
    '<code-playground id="b" language="javascript" base="/" scope="b">',
    "  console.log(String(({}).leak));",
    "</code-playground>",
    '<code-playground id="c" language="javascript" base="/" scope="a">',
    "  console.log(String(({}).leak));",
    "</code-playground>",
  ]),
);

// A chat's items (D65), with a language that has steps: a proof whose steps a
// `for` element draws.
await writeFile(
  join(out, "chat.html"),
  page(
    "Playgrounds chat test",
    [
      '<code-playground id="proof" language="logic" base="/" chrome="none" scope="chat">',
      "  a /\\ b |- b /\\ a",
      "</code-playground>",
      '<code-playground-items id="steps" for="proof" output="steps"></code-playground-items>',
    ],
    ['<link rel="stylesheet" href="/element/playground.css">'],
  ),
);
console.log(`prepared ${out}`);
