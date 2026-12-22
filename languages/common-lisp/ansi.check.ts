/**
 * Runs chapters of the test suite of the ANSI standard (github.com/pfdietz/ansi-test) on ECL as it
 * is built for the package, each in an instance of its own, and compares the tests that fail with
 * those that fail natively. Run by the `common-lisp-ansi` check, which has the reasons for the
 * chapters it takes; `ansi.lisp`, beside this file, is what both run:
 *
 *   node languages/common-lisp/ansi.check.ts <ecl-dir> <driver.lisp> <suite> <native-log> <chapter>...
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { startNode } from "./node.ts";

const [dir, driver, suite, native, ...chapters] = process.argv.slice(2);
if (!dir || !driver || !suite || !native || chapters.length === 0)
  throw new Error("usage: ansi.check.ts <ecl> <driver.lisp> <suite> <native-log> <chapter>...");

/** They compare floats to the last digit, or zeros by their sign: the C library is another one here. */
const LIBRARY = new Set(["ACOS.5", "ACOS.6", "ACOS.8", "ASINH.3", "ACOSH.3", "CIS.3"]);

const failures = (log: string) =>
  new Set([...log.matchAll(/^Test (\S+) failed$/gm)].map(([, name]) => name as string));
const there = failures(readFileSync(native, "utf8"));

const more: Record<string, Uint8Array> = {};
for (const entry of readdirSync(suite, { recursive: true, withFileTypes: true }))
  if (entry.isFile()) {
    const path = join(entry.parentPath, entry.name);
    more[relative(suite, path)] = readFileSync(path);
  }
more["scratch/empty"] = new Uint8Array();

const program = readFileSync(join(import.meta.dirname, "ansi.lisp"), "utf8");
const lisp = (text: string) => `"${text.replace(/[\\"]/g, "\\$&")}"`;

let failed = false;
for (const chapter of chapters) {
  const start = performance.now();
  let log = "";
  const ecl = await startNode(
    dir,
    driver,
    {
      print: (_, text) => {
        log += text;
      },
      told: (what, text) => {
        if (what === "message") log += `\nThe run ended: ${text}\n`;
      },
    },
    more,
  );
  const ending = await ecl.call(
    "run",
    `(:parts (("ansi" ${lisp(program)} nil)) :arguments (${lisp(chapter)}))`,
  );
  const [, count] = /^Doing (\d+) pending tests/m.exec(log) ?? [];
  const over = /^(?:\d+ out of \d+ total tests failed|No tests failed)/m.test(log);
  const only = [...failures(log)].filter((name) => !there.has(name) && !LIBRARY.has(name));
  const seconds = ((performance.now() - start) / 1000).toFixed(1);
  if (over && count && !ending && only.length === 0) {
    console.log(`ok   ${chapter}: ${count} tests as native ECL, ${seconds} s`);
    continue;
  }
  failed = true;
  console.log(
    `FAIL ${chapter}: ${count} tests, ${seconds} s; not natively: ${only.join(" ")}\n${over && !ending ? "" : `${JSON.stringify(ending)}\n${log.slice(-2000)}`}`,
  );
}
if (failed) process.exit(1);
