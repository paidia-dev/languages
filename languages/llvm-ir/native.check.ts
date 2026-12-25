/**
 * Compares the package with LLVM's own tools for Linux. Run by the `llvm-ir-native` check, under
 * Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/llvm-ir/native.check.ts <package-dir> <texts-dir>
 *
 * The directory holds, made by modules/languages/llvm-ir.nix from ./native and ./examples, each
 * text `<name>.ll` with what the program printed there, `<name>.out`, its last line the status;
 * and what `opt` made of some, `<name>.<passes>.opt`. The C programs among them were compiled for
 * a 64-bit Linux, as most texts of LLVM IR are.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";

const [dir, texts] = process.argv.slice(2);
if (!dir || !texts) throw new Error("usage: native.check.ts <package-dir> <texts-dir>");

/** What each program is given; the same in modules/languages/llvm-ir.nix. */
const INPUT = { stdin: "-9000000000 2.5 word and\nmore\nlines", argv: ["first", "second one"] };
/** What the interpreter does not know: a jump out of a call, much of the C library. */
const INTERPRETED = /^(?:vectors|squares|variables|list)$/;

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });
const read = (name: string) => readFileSync(join(texts, name), "utf8");
let failed = 0;

async function produce(output: string, text: string, options: Record<string, string> = {}) {
  const uri = pkg.open(text, { uri: "playground:///check/native.ll" });
  const input = output === "run" || output === "interpreter" ? INPUT : {};
  const { status, items } = await pkg.produce(
    {
      output,
      textDocument: { uri },
      trigger: input === INPUT ? "run" : "change",
      ...input,
      options,
    },
    { timeoutMs: 300_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const texts = items.map(({ kind, data }) => ({
    kind,
    ...(data as { stream?: string; text?: string }),
  }));
  const written = (part: (item: (typeof texts)[number]) => boolean) =>
    texts
      .filter(part)
      .map(({ text = "" }) => text)
      .join("");
  return {
    ended: status,
    stdout: written(({ stream }) => stream === "stdout"),
    stderr: written(({ stream }) => stream === "stderr"),
    code: written(({ kind }) => kind === "application/vnd.playground.code+json"),
  };
}
function same(name: string, got: string, want: string) {
  if (got === want) return console.log(`ok   ${name}`);
  failed++;
  const [ours, theirs] = [got.split("\n"), want.split("\n")];
  const at = ours.findIndex((line, i) => line !== theirs[i]);
  console.log(`FAIL ${name}: line ${at + 1} is\n  ${ours[at]}\nand natively\n  ${theirs[at]}`);
}

/** A module without the lines LLVM and this package put before it. */
const body = (module: string) =>
  module
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/^(?:;.*|source_filename.*|)\n(?:(?:;.*|source_filename.*|)\n)*/, "")
    .trimEnd();

for (const file of readdirSync(texts)
  .filter((f) => f.endsWith(".ll"))
  .sort()) {
  const name = file.slice(0, -3);
  const text = read(file);
  const [, printed = "", status = ""] = /^(.*)\n(\d+)\n$/s.exec(read(`${name}.out`)) ?? [];
  const compare = async (how: string, output: string, options = {}) => {
    const { ended, stdout, stderr } = await produce(output, text, options);
    const left = /The program ended with exit status (\d+)/.exec(stderr)?.[1];
    same(
      `${name}, ${how}`,
      `${stdout}\n${left ?? (ended === "ok" ? "0" : stderr)}`,
      `${printed}\n${status}`,
    );
  };
  await compare("run at -O0", "run", { optimize: "o0" });
  await compare("run at -O2", "run", { optimize: "o2" });
  if (INTERPRETED.test(name)) await compare("interpreted", "interpreter");
}
for (const file of readdirSync(texts)
  .filter((f) => f.endsWith(".opt"))
  .sort()) {
  const [name = "", passes = ""] = file.slice(0, -4).split(/\.(?=[\w-]+$)/);
  const level = /^O[0-3]$/.test(passes);
  const { stderr, code } = await produce(
    level ? "optimized" : "passes",
    read(`${name}.ll`),
    level ? { optimize: passes.toLowerCase() } : { pass: passes },
  );
  same(`${name}, after ${passes}`, code ? body(code) : stderr, body(read(file)));
}

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
