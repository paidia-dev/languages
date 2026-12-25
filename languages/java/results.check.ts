/**
 * Runs the programs of ./results in the package and with OpenJDK's `java`, and compares what they
 * print, on both streams, and how they end. The first line of each says what it covers of the
 * patches of TeaVM (modules/languages/_java/library) and of OpenJDK's classes. `known.java` holds
 * the differences that are left: each of its lines must differ, so that the list stays true. Run by
 * the `java-results` check. Last, that ./missing.ts lists the public classes of `java.base` which are
 * not here, and that a program which names one is told so:
 *
 *   node languages/java/results.check.ts <package-dir> <jdk> [<programs>]
 *
 * <programs>: another directory, of programs that ./results/generate.py or library.py made.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startPackage } from "@paidia/core/conformance";
import { MISSING } from "./missing.ts";

const [dir, jdk, programs] = process.argv.slice(2);
if (!dir || !jdk) throw new Error("usage: results.check.ts <package-dir> <jdk> [<programs>]");
// The programs see it as the reader's.
process.env["TZ"] = "America/New_York";
const JDK = resolve(jdk);
const PROGRAMS = programs ?? join(import.meta.dirname, "results");

interface Result {
  stdout: string;
  stderr: string;
  status: string;
}

/** A stack's frames in the class library differ, as the two libraries do. */
const ownFrames = (text: string) =>
  text.replaceAll(/^\s+at (?:java\.base\/)?javax?\..*\n/gm, "");

function underJava(name: string): Result {
  const made = mkdtempSync(join(tmpdir(), "java-results-"));
  try {
    cpSync(join(PROGRAMS, `${name}.java`), join(made, "Main.java"));
    execFileSync(join(JDK, "bin/javac"), ["-XDsuppressNotes", "-Xlint:none", "-d", made, join(made, "Main.java")]);
    const options = ["-Duser.language=en", "-Duser.country=US"];
    const { stdout, stderr, status } = spawnSync(
      join(JDK, "bin/java"),
      [...options, "-Dstdout.encoding=UTF-8", "-cp", made, "Main"],
      { cwd: made, encoding: "utf8", maxBuffer: 2 ** 28 },
    );
    return { stdout, stderr: ownFrames(stderr), status: status === 0 ? "ok" : "error" };
  } finally {
    rmSync(made, { recursive: true });
  }
}

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

async function inThePackage(name: string): Promise<Result> {
  const text = readFileSync(join(PROGRAMS, `${name}.java`), "utf8");
  const uri = pkg.open(text, { uri: "playground:///check/Main.java" });
  const { status, items } = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run", stdin: "" },
    { timeoutMs: 300_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const on = (stream: string) =>
    items
      .map((i) => i.data as { stream?: string; text: string })
      .filter((data) => data.stream === stream)
      .map((data) => data.text)
      .join("");
  const errors = items.flatMap((i) =>
    Array.isArray(i.data) ? i.data.map((d: { message: string }) => d.message) : [],
  );
  // A program that was refused has printed nothing: the reason.
  const stdout = on("stdout") + on("stderr") === "" ? `${errors.join("\n")}\n` : on("stdout");
  return { stdout, stderr: ownFrames(on("stderr")), status };
}

let failed = 0;
for (const file of readdirSync(PROGRAMS).sort()) {
  if (!file.endsWith(".java")) continue;
  const name = file.replace(/\.java$/, "");
  const [want, got] = [underJava(name), await inThePackage(name)];
  const lines = (r: Result) => `${r.stdout}--- stderr\n${r.stderr}--- ${r.status}`.split("\n");
  const [java, here] = [lines(want), lines(got)];
  const wrong: string[] = [];
  if (name === "known") {
    const count = want.stdout.trimEnd().split("\n").length;
    for (let i = 0; i < count; i++) if (java[i] === here[i]) wrong.push(`no longer: ${java[i]}`);
  } else
    for (let i = 0; i < Math.max(java.length, here.length); i++)
      if (java[i] !== here[i]) wrong.push(`java ${java[i]}\n     here ${here[i]}`);
  console.log(wrong.length === 0 ? `ok   ${name}: ${java.length} lines` : `FAIL ${name}:`);
  for (const line of programs ? wrong : wrong.slice(0, 10)) console.log(`     ${line}`);
  if (wrong.length > 0) failed++;
}

// The public classes of java.base, by the names that a program can write.
const LISTS = `import java.nio.file.*;
void main() throws Exception {
    var root = Path.of(java.net.URI.create("jrt:/java.base"));
    for (var e : Object.class.getModule().getDescriptor().exports()) {
        if (e.isQualified()) continue;
        try (var files = Files.list(root.resolve(e.source().replace('.', '/')))) {
            for (var name : files.map(f -> f.getFileName().toString()).filter(f -> f.matches("\\\\w+\\\\.class")).toList()) {
                var full = e.source() + "." + name.substring(0, name.length() - 6);
                if (java.lang.reflect.Modifier.isPublic(Class.forName(full, false, null).getModifiers())) IO.println(full);
            }
        }
    }
}
`;
const made = mkdtempSync(join(tmpdir(), "java-results-"));
writeFileSync(join(made, "Main.java"), LISTS);
const classes = execFileSync(join(JDK, "bin/java"), [join(made, "Main.java")], { encoding: "utf8" })
  .trim()
  .split("\n")
  .sort();
rmSync(made, { recursive: true });

/** What is said of each class, by the name that a compact source file gives it, or nothing. */
async function saidOf(names: string[]): Promise<(string | undefined)[]> {
  const said: (string | undefined)[] = names.map(() => undefined);
  // javac tells no more than 100 errors.
  for (let from = 0; from < names.length; from += 90) {
    const part = names.slice(from, from + 90);
    const lines = part.map((name, i) => `Class<?> c${i} = ${name}.class;`);
    const uri = pkg.open(["void main() {", ...lines, "}", ""].join("\n"), {
      uri: "playground:///check/Main.java",
    });
    const { items } = await pkg.produce(
      { output: "run", textDocument: { uri }, trigger: "run" },
      { timeoutMs: 300_000 },
    );
    pkg.notify("textDocument/didClose", { textDocument: { uri } });
    for (const { data } of items)
      if (Array.isArray(data))
        for (const d of data as { range: { start: { line: number } }; message: string }[])
          said[from + d.range.start.line - 1] = d.message;
  }
  return said;
}

const sentence = (name: string) =>
  `This playground does not have ${name}: its class library is a part of Java's.`;
const [byFull, simple] = [await saidOf(classes), (name: string) => name.replace(/.*\./, "")];
const missing = classes.filter((_, i) => byFull[i] !== undefined);
const listed = Object.entries(MISSING).flatMap(([pkg, names]) =>
  names.trim().split(/\s+/).map((name) => `${pkg}.${name}`),
);
const wrong = [
  // Of a package that is missing whole, the package.
  ...missing.filter((name) => {
    const said = byFull[classes.indexOf(name)];
    return said !== sentence(name) && said !== sentence(name.replace(/\.\w+$/, ""));
  }),
  ...missing.filter((name) => !listed.includes(name)).map((name) => `add ${name}`),
  ...listed.filter((name) => !missing.includes(name)).map((name) => `remove ${name}`),
];
// A name that another package has too is that one's, or could be either's.
const here = new Set(classes.filter((name) => !missing.includes(name)).map(simple));
const alone = missing.filter((name) => !here.has(simple(name)));
const bySimple = await saidOf(alone.map(simple));
for (const [i, name] of alone.entries())
  if (!missing.some((m) => simple(m) === simple(name) && bySimple[i] === sentence(m)))
    wrong.push(`${name}: ${bySimple[i]}`);
if (missing.length === 0 || wrong.length > 0) {
  failed++;
  console.log(`FAIL the classes of java.base (languages/java/missing.ts):\n${wrong.join("\n")}`);
} else
  console.log(`ok   ${missing.length} of ${classes.length} classes of java.base are said to be missing`);
await pkg.close();
if (failed > 0) process.exit(1);
