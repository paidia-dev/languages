/**
 * Compares the `bytecode` listing (./bytecode.ts) with the JDK's own `javap -c -p` on the class
 * files the JDK's javac makes of the examples: the same methods, instructions, operands,
 * branches and exception tables. Run by the `java-bytecode` check:
 *
 *   node languages/java/bytecode.check.ts <jdk> <class-dir>
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { listClass } from "./bytecode.ts";

const [jdk, dir] = process.argv.slice(2);
if (!jdk || !dir) throw new Error("usage: bytecode.check.ts <jdk> <class-dir>");

// The spaces between columns, and the parts of a class's first line the listing leaves out
// (type parameters, `Compiled from`), are not compared.
const normal = (text: string) =>
  text
    .split("\n")
    .filter((line) => line !== "" && !line.startsWith("Compiled from "))
    .map((line) => line.trim().replace(/\s+/g, " "));

let failed = 0;
const files = readdirSync(dir).filter((f) => f.endsWith(".class"));
if (files.length === 0) throw new Error(`${dir}: no class files`);
for (const file of files) {
  const path = join(dir, file);
  const want = normal(
    execFileSync(join(jdk, "bin/javap"), ["-J-Dstdout.encoding=UTF-8", "-c", "-p", path], {
      encoding: "utf8",
    }),
  );
  const got = normal(listClass(new Uint8Array(readFileSync(path))).text);
  const at = want.findIndex((line, i) => line !== got[i]);
  if (at === -1 && want.length === got.length) {
    console.log(`ok   ${file}: ${got.length} lines`);
    continue;
  }
  failed++;
  console.log(`FAIL ${file}, line ${at}:\n  javap ${want[at]}\n  ours  ${got[at]}`);
}
if (failed > 0) process.exit(1);
