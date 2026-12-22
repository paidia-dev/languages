/**
 * Runs each program of ./native on the page's worker and with native Idris 2 (`idris2` on the
 * PATH: its default backend, Chez Scheme), and compares what they print. Run by the
 * `idris2-native` check, under Node.js:
 *
 *   node languages/idris2/native.check.ts <package-dir> <programs-dir>
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";

const [dir, programs] = process.argv.slice(2);
if (!dir || !programs) throw new Error("usage: native.check.ts <package-dir> <programs-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"] });
let wrong = 0;
for (const name of readdirSync(programs).filter((name) => name.endsWith(".idr"))) {
  const uri = pkg.open(readFileSync(join(programs, name), "utf8"));
  const { status, items } = await pkg.produce({
    output: "run",
    textDocument: { uri },
    trigger: "run",
  });
  const here = items
    .map(({ data }) => (data as { text?: string }).text ?? `${JSON.stringify(data)}\n`)
    .join("");

  const work = mkdtempSync(join(tmpdir(), "idris2-"));
  copyFileSync(join(programs, name), join(work, name));
  const native = execFileSync("idris2", ["-p", "contrib", "-x", "main", name], {
    cwd: work,
    encoding: "utf8",
  });

  const [mine, theirs] = [here.split("\n"), native.split("\n")];
  const different = theirs.flatMap((line, i) => (line === mine[i] ? [] : [i]));
  if (status === "ok" && different.length === 0 && mine.length === theirs.length) {
    console.log(`ok   ${name}: ${theirs.length} lines`);
    continue;
  }
  wrong++;
  console.log(`FAIL ${name}: ${status}, ${different.length} of ${theirs.length} lines differ`);
  for (const i of different.slice(0, 10))
    console.log(`  native ${theirs[i]?.slice(0, 1000)}\n  here   ${mine[i]?.slice(0, 1000)}`);
}
await pkg.close();
if (wrong > 0) process.exit(1);
