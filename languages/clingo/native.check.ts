/**
 * Compares the first output of this package with the native command of the same version: the whole
 * text, but for times, and whether it ends with an error. The programs are the package's examples
 * and those of clingo's own tests that have no script, with the arguments the tests give; a test in
 * Lua is compared with the answer sets clingo's repository keeps for it, as the native build here
 * has no Lua. Run by the `clingo-native` check, under Node.js in the world the sandbox frame gives a
 * worker:
 *
 *   node languages/clingo/native.check.ts <package-dir> <clingo> <clingo's app/clingo/tests>
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";

const [dir, native, tests] = process.argv.slice(2);
if (!dir || !native || !tests)
  throw new Error("usage: native.check.ts <package-dir> <clingo> <tests>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** The text without what a clock or a file's name decides. */
const settled = (text: string) =>
  text
    .replace(/ \(Time: [\d.]+s\)/g, "")
    .replace(/^((?:CPU )?Time +): .*$/gm, "$1")
    .replace(/^Reading from .*$/gm, "Reading")
    .replace(/(?:<stdin>|[\w./-]+\.lp):(?=\d+:\d)/g, "program:");

async function ours(text: string, argv: string[], stdin: string) {
  const uri = pkg.open(text, { uri: "playground:///check/native.lp" });
  const result = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run", argv, stdin },
    { timeoutMs: 120_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const said = (stream: string) =>
    result.items
      .flatMap((i) =>
        i.kind === "text/x-ansi" ? [i.data as { stream: string; text: string }] : [],
      )
      .filter((d) => d.stream === stream)
      .map((d) => d.text)
      .join("");
  return { status: result.status, stdout: said("stdout"), stderr: said("stderr") };
}

let compared = 0;
let failed = 0;
function expect(name: string, got: unknown, want: unknown) {
  compared++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failed++;
  console.log(
    `FAIL ${name}\n--- wanted\n${JSON.stringify(want).slice(0, 3000)}\n--- got\n${JSON.stringify(got).slice(0, 3000)}`,
  );
}

/** The answer sets of each call, sorted, and the result, as clingo's tests/run.py writes them. */
function answers(text: string): string {
  const lines: string[] = [];
  let sets: string[] = [];
  let step = 0;
  let result = "ERROR";
  const close = () => {
    if (step > 0) lines.push(`Step: ${step}`, ...sets.sort());
    step++;
    sets = [];
  };
  const all = text.split("\n");
  // A call's sets are written where the next line follows, as run.py does.
  let next = false;
  for (let i = 0; i < all.length; i++) {
    const line = all[i] as string;
    if (next) close();
    next = false;
    if (line.startsWith("Answer: ")) sets.push((all[++i] ?? "").trim().split(" ").sort().join(" "));
    else if (line.startsWith("Solving...")) next = true;
    else {
      const [, found] = /^(SATISFIABLE|UNSATISFIABLE|UNKNOWN|OPTIMUM FOUND)/.exec(line) ?? [];
      if (!found) continue;
      result = { SATISFIABLE: "SAT", UNSATISFIABLE: "UNSAT" }[found] ?? found;
      next = true;
    }
  }
  return `${[...lines, result].join("\n")}\n`;
}

async function compare(name: string, file: string, argv: string[], stdin = "") {
  const text = readFileSync(file, "utf8");
  const { status, stdout, stderr } = spawnSync(
    native as string,
    [file, ...(stdin ? ["-"] : []), ...argv],
    { encoding: "utf8", input: stdin, maxBuffer: 1 << 28 },
  );
  expect(
    name,
    await ours(text, argv, stdin).then((o) => [o.status, settled(o.stdout), settled(o.stderr)]),
    [[0, 10, 20, 30].includes(status ?? -1) ? "ok" : "error", settled(stdout), settled(stderr)],
  );
}

const beside = (file: string, extension: string) => {
  const path = file.replace(/\.lp$/, extension);
  return existsSync(path) ? readFileSync(path, "utf8") : "";
};
const words = (text: string) => text.split(/\s+/).filter((word) => word !== "");
const programs = (folder: string) =>
  readdirSync(folder)
    .filter((name) => name.endsWith(".lp"))
    .map((name) => join(folder, name));

for (const file of programs(join(dir, "examples"))) {
  if (readFileSync(file, "utf8").includes("#script")) continue;
  await compare(file, file, words(beside(file, ".argv")), beside(file, ".stdin"));
}
for (const file of programs(join(tests, "lp")))
  await compare(file, file, ["0", ...words(beside(file, ".cmd"))]);
for (const file of programs(join(tests, "lua"))) {
  const text = readFileSync(file, "utf8");
  const want = beside(file, ".sol");
  // As run.py does: these need threads. And this package prints no more than 1,000 answer sets.
  if (/async_=|solve_async/.test(text) || want.split("\n").length > 1000) continue;
  const { stdout } = await ours(text, ["0", "-Wnone", ...words(beside(file, ".cmd"))], "");
  expect(file, answers(stdout), want);
}

await pkg.close();
console.log(`${compared} programs compared, ${failed} differ`);
process.exit(failed === 0 && compared > 60 ? 0 : 1);
