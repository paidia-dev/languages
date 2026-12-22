/**
 * Compiles a site's own libraries to ECL's bytecode, and adds the names they export to the editor's.
 * Run by the engine in modules/languages/common-lisp.nix:
 *
 *   node languages/common-lisp/library.ts <ecl-dir> <driver.lisp> <words.json> <sources> <out-dir>
 *
 * Each `<name>.lisp` of the folder of sources gives `<name>.fasc`. The first that ECL refuses ends
 * the build with its name and the reason.
 */
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { askWords } from "./ask-words.ts";
import { startNode } from "./node.ts";

const [dir, driver, words, sources, out] = process.argv.slice(2);
if (!dir || !driver || !words || !sources || !out)
  throw new Error("usage: library.ts <ecl> <driver.lisp> <words.json> <sources> <out-dir>");

const files = readdirSync(sources).sort();
const names = files.map((file) => file.replace(/\.lisp$/, ""));
const texts = Object.fromEntries(files.map((file) => [file, readFileSync(join(sources, file))]));

const compiled: Record<string, Uint8Array> = {};
for (const name of names) {
  let said = "";
  let failed = "";
  const ecl = await startNode(
    dir,
    driver,
    {
      print: (_, text) => {
        said += text;
      },
      told: (what, text) => {
        if (what === "message") failed = text;
      },
    },
    texts,
  );
  const ending = await ecl.call("build", name);
  if (failed || ending) {
    console.error(`The library ${name} does not build: ${failed || JSON.stringify(ending)}`);
    if (said.trim()) console.error(said.trimEnd());
    process.exit(1);
  }
  compiled[`${name}.fasc`] = ecl.file(`${name}.fasc`);
}
for (const [file, bytes] of Object.entries(compiled)) writeFileSync(join(out, file), bytes);
writeFileSync(join(out, "libraries.json"), `${JSON.stringify(names)}\n`);

if (names.length === 0) copyFileSync(words, join(out, "words.json"));
else {
  const theirs = (await askWords(dir, driver, names, compiled)).filter((w) => w.kind !== "symbol");
  const known = JSON.parse(readFileSync(words, "utf8")) as unknown[];
  writeFileSync(join(out, "words.json"), `${JSON.stringify([...known, ...theirs])}\n`);
  console.log(`${names.join(", ")}: ${theirs.length} names`);
}
