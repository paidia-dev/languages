/**
 * Runs the programs of Rzk's own test suite (rzk/test/typecheck/cases, which its SCHEMA.md
 * describes) through the package, and compares what `run` says with what the suite expects of the
 * default checker (it asks for no words of a message there): the verdict, the first error's kind and
 * place, the number of errors, and the warnings. Run by the `rzk-upstream` check:
 *
 *   node languages/rzk/upstream.ts <package-dir> <cases-dir>
 *
 * A hole that the suite wants as an error is a warning here, since `run` collects holes, as
 * `rzk typecheck --allow-holes` does. Left out: the case of a Markdown file, since a playground's
 * document is plain Rzk. The files of a case with several are put into one, as the playground has
 * one; their names stay in one scope.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";

const [dir, cases] = process.argv.slice(2);
if (!dir || !cases) throw new Error("usage: upstream.ts <package-dir> <cases-dir>");

interface Expected {
  status: string;
  tag?: string;
  /** Where the first error begins: its file, if the case has several, and the place in it. */
  file?: string;
  line?: number;
  column?: number;
  count?: number;
  modules: string[];
  warnings?: string[];
}

/** The fields of an expectation that the check compares; the files hold only these shapes of YAML. */
function expectation(yaml: string): Expected {
  const lines = yaml.split("\n");
  const value = (key: string) =>
    lines
      .find((l) => l.startsWith(`${key}:`))
      ?.slice(key.length + 1)
      .trim();
  const unquoted = (s: string) =>
    /^".*"$/.test(s) ? (JSON.parse(s) as string) : s.replace(/^'(.*)'$/, "$1");
  const list = (key: string): string[] | undefined => {
    const at = lines.findIndex((l) => l.startsWith(`${key}:`));
    if (at < 0) return undefined;
    const items: string[] = [];
    for (const line of lines.slice(at + 1)) {
      const item = /^\s*- (.*)$/.exec(line)?.[1];
      if (item === undefined) break;
      items.push(unquoted(item.trim()));
    }
    return items;
  };
  /** The items of a list of maps, each with its fields as text. */
  const entries = (key: string) =>
    lines
      .slice(lines.findIndex((l) => l.startsWith(`${key}:`)))
      .join("\n")
      .split(/\n(?=\S)/, 1)[0]
      ?.split(/^ {2}- /m)
      .slice(1)
      .map((item) =>
        Object.fromEntries([...item.matchAll(/^ *(\w+): *(.*)$/gm)].map((m) => m.slice(1))),
      );
  const has = (key: string) => lines.some((l) => l.startsWith(`${key}:`));
  const errors = has("errors") ? (entries("errors") ?? []) : undefined;
  const first = (key: string): string | undefined =>
    value(`nbe_${key}`) ?? errors?.[0]?.[`nbe_${key}`] ?? value(key) ?? errors?.[0]?.[key];
  const range = first("range") ?? "";
  const [, line, column] = /start: \[(\d+), *(\d+)\]/.exec(range) ?? [];
  const warnings = ["nbe_warnings", "warnings"].find(has);
  const defined = <T>(key: string, v: T | undefined) => (v === undefined ? {} : { [key]: v });
  return {
    status: value("status") ?? "",
    modules: list("modules") ?? [],
    ...defined("tag", first("error_tag")),
    ...defined("file", /file: ([^,]+),/.exec(range)?.[1]),
    ...defined("line", line && Number(line)),
    ...defined("column", column && Number(column)),
    ...defined("count", errors?.length),
    ...defined("warnings", warnings && (entries(warnings) ?? []).map((w) => w["tag"] ?? "")),
  };
}

interface Diagnostic {
  range: { start: { line: number; character: number } };
  severity: number;
  code?: string;
  message: string;
}

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });
const files = (await readdir(cases, { recursive: true })).filter((f) => f.endsWith("expect.yaml"));
let failed = 0;
let ran = 0;
for (const file of files.sort()) {
  const expected = expectation(await readFile(join(cases, file), "utf8"));
  const sources = expected.modules.length
    ? expected.modules.map((m) => join(file, "..", m))
    : [file.replace(/\.expect\.yaml$/, ".rzk")];
  if (sources.some((s) => !s.endsWith(".rzk"))) continue;
  const texts = await Promise.all(sources.map((s) => readFile(join(cases, s), "utf8")));
  const text = texts.map((t, i) => (i === 0 ? t : t.replace(/^#lang rzk-1/m, ""))).join("\n");
  const before = texts.slice(0, Math.max(0, expected.modules.indexOf(expected.file ?? "")));
  const offset = before.reduce((n, t) => n + t.split("\n").length, 0);
  const uri = pkg.open(text, { uri: `playground:///check/${ran++}.rzk` });
  const { status, items } = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run" },
    { timeoutMs: 120_000 },
  );
  const found = items
    .filter((i) => i.kind === "application/vnd.playground.diagnostics+json")
    .flatMap((i) => i.data as Diagnostic[]);
  const errors = found.filter((d) => d.severity === 1);
  const [first] = errors;
  if (expected.tag?.endsWith("Hole") && status === "ok")
    if (found.some((d) => d.code === "hole")) continue;
  const wrong = [
    status !== expected.status && `status ${status}`,
    expected.tag !== undefined && first?.code !== expected.tag && `error ${first?.code}`,
    expected.line !== undefined &&
      first?.range.start.line !== offset + expected.line - 1 &&
      `line ${(first?.range.start.line ?? -1) + 1}`,
    expected.column !== undefined &&
      first?.range.start.character !== expected.column - 1 &&
      `column ${(first?.range.start.character ?? -1) + 1}`,
    expected.count !== undefined && errors.length !== expected.count && `${errors.length} errors`,
    expected.warnings !== undefined &&
      found
        .filter((d) => d.severity === 2 && d.code !== "hole")
        .map((d) => d.code)
        .sort()
        .join() !== [...expected.warnings].sort().join() &&
      `warnings ${found.filter((d) => d.severity === 2).map((d) => d.code)}`,
  ].filter((w) => w !== false);
  if (wrong.length === 0) continue;
  failed++;
  console.log(`FAIL ${file}: ${wrong.join(", ")}\n${first?.message ?? ""}`);
}
await pkg.close();
console.log(`${ran - failed} of ${ran} as expected`);
if (failed > 0 || ran < 350) process.exit(1);
