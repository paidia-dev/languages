/**
 * Checks a package that was built with libraries (docs/plan.md L61): a program that uses a
 * published one and one of the site's own runs and prints what it must, in each variant; the
 * editor has nothing against it, and hovers and completes the libraries' names; an import that is
 * not there is an error in the run and is marked in the editor. Run by each `checks.<id>-libraries`
 * (modules/languages/_libraries-check.nix), under Node.js in the world the sandbox frame gives a
 * worker, or through a loopback remote:
 *
 *   node languages/libraries.check.ts <package-dir> <case.json>
 */
import { readFile } from "node:fs/promises";
import { hoverText, startPackage } from "@paidia/core/conformance";
import type { Diagnostic } from "@paidia/protocol";
import { hasRemote, startRemote } from "../tests/remote.ts";

interface Case {
  program: string;
  /** How many of its first lines are the page's own, hidden from the reader. */
  hidden?: number;
  /** What the program prints. */
  prints: string;
  /** The place in the program, by the text that starts there, and what a hover there says. */
  hover: Record<string, string>;
  /** The place, by the text that ends there, and a name that is offered. */
  completion: Record<string, string>;
  /** A program whose import is not there, and what the run and the editor say. */
  missing: { program: string; message: string };
}

const [dir, file] = process.argv.slice(2);
if (!dir || !file) throw new Error("usage: libraries.check.ts <package-dir> <case.json>");
const wanted = JSON.parse(await readFile(file, "utf8")) as Case;
const timeoutMs = 300_000;

const loopback = hasRemote() ? await startRemote() : undefined;
let failed = 0;
function expect(name: string, ok: boolean, got: unknown) {
  if (!ok) failed++;
  console.log(ok ? `ok   ${name}` : `FAIL ${name}: got ${JSON.stringify(got)}`);
}

/** The position in `text` of the first `mark`, or of where it ends. */
function place(text: string, mark: string, end = false) {
  const at = text.indexOf(mark);
  if (at < 0) throw new Error(`${JSON.stringify(mark)} is not in the program`);
  const before = text.slice(0, at + (end ? mark.length : 0)).split("\n");
  return { line: before.length - 1, character: (before.at(-1) ?? "").length };
}

interface Table {
  columns: string[];
  rows: unknown[][];
  null?: string;
}
/** A table as text, a line for each row, with the table's own word for a cell that is null. */
const tableText = ({ columns, rows, null: word = "" }: Table) =>
  [columns, ...rows].map((row) => `${row.map((cell) => cell ?? word).join("\t")}\n`).join("");

/** The errors and warnings: a tool may also tell what it did. */
const messages = (diagnostics: readonly Diagnostic[]) =>
  diagnostics.filter((d) => (d.severity ?? 1) <= 2).map((d) => d.message);

for (let variant = 0, count = 1; variant < count; variant++) {
  // A remote chooses what runs there.
  const pkg = await startPackage(dir, loopback ? { remote: loopback.remote } : { variant });
  if (!loopback) count = Math.max(...pkg.manifest.workers.map((w) => w.variants.length));
  const label = count > 1 ? `variant ${variant}: ` : "";
  const run = async (text: string, firstLine = 0) => {
    const codeStart = text.split("\n", firstLine).reduce((sum, line) => sum + line.length + 1, 0);
    const uri = pkg.open(text, { context: { firstLine, codeStart, afterLength: 0, files: [] } });
    const { status, items } = await pkg.produce(
      { output: "run", textDocument: { uri }, trigger: "run" },
      { timeoutMs },
    );
    // An item sent again under its id takes the place of the one before.
    const last = new Map(items.map((item, n) => [item.id ?? n, item]));
    const said = [...last.values()].flatMap((i) =>
      i.kind === "application/vnd.playground.diagnostics+json"
        ? messages(i.data as Diagnostic[])
        : i.kind === "text/x-ansi"
          ? [(i.data as { text: string }).text]
          : i.kind === "application/vnd.playground.table+json"
            ? [tableText(i.data as Table)]
            : i.kind === "text/plain"
              ? [String(i.data)]
              : [],
    );
    return { status, printed: said.join(""), said };
  };

  // Twice: a run must not change what the next one finds.
  for (const round of ["", " again"]) {
    const { status, printed } = await run(wanted.program, wanted.hidden);
    expect(`${label}the program runs${round}`, status === "ok" && printed === wanted.prints, {
      status,
      printed,
    });
  }
  const uri = pkg.open(wanted.program);
  const found = messages(await pkg.diagnostics(uri, { timeoutMs }));
  expect(`${label}the editor has nothing against it`, found.length === 0, found);
  // Completion first: an editor may answer a hover at once, and say that its types still load.
  for (const [mark, name] of Object.entries(wanted.completion)) {
    const answer = (await pkg.request(
      "textDocument/completion",
      { textDocument: { uri }, position: place(wanted.program, mark, true) },
      { timeoutMs },
    )) as { label: string }[] | { items: { label: string }[] } | null;
    const labels = (Array.isArray(answer) ? answer : (answer?.items ?? [])).map((i) => i.label);
    expect(`${label}completion after ${mark}`, labels.includes(name), labels.slice(0, 20));
  }
  for (const [mark, contains] of Object.entries(wanted.hover)) {
    const position = place(wanted.program, mark);
    const answer = (await pkg.request(
      "textDocument/hover",
      { textDocument: { uri }, position },
      { timeoutMs },
    )) as { contents: unknown } | null;
    const text = answer === null ? "" : hoverText(answer.contents);
    expect(`${label}hover at ${mark}`, text.includes(contains), text);
  }

  const { status, said } = await run(wanted.missing.program);
  const message = wanted.missing.message;
  expect(
    `${label}a missing library is the run's error`,
    status === "error" && said.some((s) => s.includes(message)),
    { status, said },
  );
  const marked = messages(await pkg.diagnostics(pkg.open(wanted.missing.program), { timeoutMs }));
  expect(
    `${label}and is marked in the editor`,
    marked.some((m) => m.includes(message)),
    marked,
  );
  await pkg.close();
}
await loopback?.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
process.exit(0);
