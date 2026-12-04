/**
 * The Compile output against native GHC, and Run's warnings. Run by the
 * `haskell-compile` check:
 *
 *   node languages/haskell/compile.check.ts <package-dir> <expected-dir>
 *
 * `<expected-dir>` holds `<name>.expected` for each `compile/<name>.hs`: what
 * the same GHC version, native, printed for `ghc -c -v0 -Wall` on the file as
 * `Main.hs` (the check builds it). The Compile output's text must equal it
 * byte for byte.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { openPackage } from "./harness.ts";

const [dir, expectedDir] = process.argv.slice(2);
if (!dir || !expectedDir) throw new Error("usage: compile.check.ts <package-dir> <expected-dir>");

const harness = await openPackage(dir);

let failed = 0;
function expect(name: string, condition: boolean, detail: () => string) {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${detail()}`);
  }
}

const sources = new URL("./compile/", import.meta.url);
const names = (await readdir(sources)).filter((f) => f.endsWith(".hs")).map((f) => f.slice(0, -3));
for (const name of names.sort()) {
  const code = await readFile(new URL(`${name}.hs`, sources), "utf8");
  const expected = await readFile(join(expectedDir, `${name}.expected`), "utf8");
  const got = await harness.compile(code);
  expect(
    `compile/${name}: GHC's text, byte for byte`,
    got.text === expected && expected !== "",
    () => `got ${JSON.stringify(got.text)}\nexpected ${JSON.stringify(expected)}`,
  );
  expect(
    `compile/${name}: status`,
    got.status === (name === "warnings" ? "ok" : "error"),
    () => got.status,
  );
}

{
  const got = await harness.run('import Data.List (sort)\n\nmain :: IO ()\nmain = putStrLn "hi"\n');
  expect(
    "a run that compiles with a -Wall warning shows it",
    got.status === "ok" &&
      got.text === "hi\n" &&
      got.diagnostics.some((d) => d.includes("warning") && d.includes("import")),
    () => JSON.stringify(got),
  );
}

await harness.terminate();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
