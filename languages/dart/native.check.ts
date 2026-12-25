/**
 * Runs each program of ./native with the built package and with Dart on the computer, and compares
 * what they print, on both streams, and how they end. Run by the `dart-native` check, under Node.js
 * in the world the sandbox frame gives a worker:
 *
 *   node languages/dart/native.check.ts <package-dir> <dart>
 *
 * What differs, and is not in the programs: the words of some errors (a method that is not there, a
 * range without a name, a pattern that is no regular expression), what `toString` says of a function
 * and of a regular expression, and all that needs a computer (./behaviour.check.ts).
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";

const [dir, dart] = process.argv.slice(2);
if (!dir || !dart) throw new Error("usage: native.check.ts <package-dir> <dart>");

const stdin = "Ada\nsecond\nxyz\nthe end";
const argv = ["a", "b c"];

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });
const programs = join(import.meta.dirname, "native");
const scratch = mkdtempSync(join(tmpdir(), "dart-native-"));

/** Standard error without the calls inside Dart's own libraries, which only a computer shows. */
const plain = (text: string): string =>
  text
    .split("\n")
    .filter((line) => !/^#\d+ .*\(dart:|^<asynchronous suspension>$/.test(line))
    .map((line) => line.replace(/^#\d+ +/, "# ").replace(/\(file:\/\/.*\//, "("))
    .join("\n");

let failed = 0;
try {
  for (const file of readdirSync(programs).sort()) {
    const text = readFileSync(join(programs, file), "utf8");
    cpSync(join(programs, file), join(scratch, "main.dart"));
    const native = spawnSync(dart, ["run", "main.dart", ...argv], {
      cwd: scratch,
      input: stdin,
      encoding: "utf8",
      timeout: 60_000,
    });
    const code = native.status ? `The program ended with exit status ${native.status}.\n` : "";
    const wanted = {
      stdout: native.stdout,
      // An error that nothing caught ends a program with 255, and says so itself.
      stderr: plain(native.stderr) + (native.status === 255 ? "" : code),
    };

    const uri = `playground:///native/${file}`;
    pkg.open(text, { uri });
    const result = await pkg.produce(
      { output: "run", textDocument: { uri }, trigger: "run", stdin, argv },
      { timeoutMs: 60_000 },
    );
    pkg.notify("textDocument/didClose", { textDocument: { uri } });
    const got = { stdout: "", stderr: "" };
    for (const { kind, data } of result.items) {
      if (kind !== "text/x-ansi") continue;
      const { stream, text } = data as { stream: "stdout" | "stderr"; text: string };
      got[stream] += text;
    }
    got.stderr = plain(got.stderr);
    for (const stream of ["stdout", "stderr"] as const) {
      if (got[stream] === wanted[stream]) continue;
      failed++;
      const [ours, theirs] = [got[stream].split("\n"), wanted[stream].split("\n")];
      const at = theirs.findIndex((line, i) => line !== ours[i]);
      console.log(
        `FAIL ${file}, ${stream}, line ${at + 1}:\n  ${ours[at]}\nnative:\n  ${theirs[at]}`,
      );
    }
    console.log(`${file}: ${wanted.stdout.split("\n").length} lines`);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
  pkg.close?.();
}
process.exit(failed === 0 ? 0 : 1);
