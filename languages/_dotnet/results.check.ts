/**
 * Checks that programs give here what the SDK's own runtime gives: each program of a directory runs
 * in the package, and what it prints on both streams, its trace and its exit code are compared with
 * the SDK's (the shell function `native`, modules/languages/_dotnet/default.nix). The compiler's
 * warnings, which come first here and which the SDK prints when it builds, are left out. What differs,
 * and is known to, is in each language's behaviour check instead.
 *
 *   node languages/_dotnet/results.check.ts <package-dir> <programs-dir> <results-dir>
 */
import { readdirSync, readFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { started } from "./check.ts";
import { warningLine } from "./messages.ts";

const [dir, programs, results] = process.argv.slice(2);
if (!dir || !programs || !results)
  throw new Error("usage: results.check.ts <package-dir> <programs-dir> <results-dir>");

/** What every program is given; the check's Nix module gives the SDK's the same. */
const given = { stdin: "Ada\nxy\nlast", argv: ["one", "two words"] };

const { run } = await started(dir, ["outputs"]);
let failed = 0;
for (const file of readdirSync(programs).sort()) {
  const name = basename(file, extname(file));
  const wanted = (of: string) => readFileSync(join(results, `${name}.${of}`), "utf8");
  const code = Number(wanted("code"));
  const got = await run(readFileSync(join(programs, file), "utf8"), given);
  const err = wanted("err") + (code === 0 || code === 134 ? "" : `The program ended with exit status ${code}.\n`);
  const warned = got.diagnostics
    .filter(({ severity }) => severity === 2)
    .map((one) => warningLine(one, 0))
    .join("");
  const ran = got.err.startsWith(warned) ? got.err.slice(warned.length) : got.err;
  const differences = [
    ...compared("standard output", got.out, wanted("out")),
    ...compared("standard error", ran, err),
  ];
  if (got.status !== (code === 0 ? "ok" : "error"))
    differences.push(`status ${got.status}: ${JSON.stringify(got.diagnostics)}`);
  if (differences.length === 0) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${differences.join("\n")}`);
  }
}
process.exit(failed === 0 ? 0 : 1);

/** The lines that differ, a few of them. */
function compared(what: string, got: string, want: string): string[] {
  // .NET's own data of cultures has a plain space where ICU's has a narrow one, in some.
  const [gotLines, wantLines] = [got, want].map((text) =>
    text.replaceAll("\u202f", " ").split("\n"),
  ) as [string[], string[]];
  const found: string[] = [];
  for (let at = 0; at < Math.max(gotLines.length, wantLines.length) && found.length < 24; at++)
    if (gotLines[at] !== wantLines[at])
      found.push(
        `  ${what}, line ${at + 1}:\n    here ${JSON.stringify(gotLines[at])}\n    .NET ${JSON.stringify(wantLines[at])}`,
      );
  return found;
}
