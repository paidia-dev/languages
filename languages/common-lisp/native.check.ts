/**
 * Checks that programs print in the built package what the same ECL prints natively, but for
 * addresses. Run by the `common-lisp-native` check, under Node.js in the world the sandbox frame
 * gives a worker; the second folder has what native ECL printed, `<program>.out`:
 *
 *   node languages/common-lisp/native.check.ts <package-dir> <native-dir>
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";

const [dir, native] = process.argv.slice(2);
if (!dir || !native) throw new Error("usage: native.check.ts <package-dir> <native-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });
const programs = join(import.meta.dirname, "native");
const lines = (text: string) =>
  text
    .replace(/0x[0-9a-f]+/g, "0x")
    .trimEnd()
    .split("\n");

let failed = 0;
for (const file of readdirSync(programs).sort()) {
  const uri = pkg.open(readFileSync(join(programs, file), "utf8"), {
    uri: `playground:///native/${file}`,
  });
  const { items, status } = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run" },
    { timeoutMs: 120_000 },
  );
  const text = items
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => (i.data as { text: string }).text)
    .join("");
  const here = lines(text);
  const there = lines(readFileSync(join(native, `${file.replace(/\.lisp$/, "")}.out`), "utf8"));
  const different = there.flatMap((line, i) =>
    line === here[i] ? [] : [`  ${line}\n    here: ${here[i]}`],
  );
  if (status === "ok" && different.length === 0 && here.length === there.length) {
    console.log(`ok   ${file}: ${there.length} lines as native ECL`);
    continue;
  }
  failed++;
  console.log(
    `FAIL ${file}: ${status}, ${here.length} lines for ${there.length}\n${different.slice(0, 40).join("\n")}`,
  );
}

await pkg.close();
if (failed > 0) process.exit(1);
