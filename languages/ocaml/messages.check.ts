/**
 * A corpus of typical beginners' errors (fixtures/messages/*.ml), each given to
 * Merlin and to the toplevel, and what each says set side by side
 * (the framework's docs/plan.md D62). The table is the result: where Merlin's message and the
 * toplevel's differ, a page that shows both (the editor's underline and the
 * output) shows two wordings. The check fails only if a program is accepted by
 * neither (the corpus must be erroneous, or warn) or a session fails. Nix's
 * `ocaml-messages` runs it:
 *
 *   node languages/ocaml/messages.check.ts <built package>
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { checker, loadPackage, session } from "./harness.ts";

const { packageDir, manifest } = await loadPackage(process.argv[2], "messages.check.ts");

const failures: string[] = [];
const check = checker(failures);

const dir = new URL("./fixtures/messages/", import.meta.url);
const names = (await readdir(dir)).filter((n) => n.endsWith(".ml")).sort();

/** A message on one line. */
const flat = (message: string) => message.replace(/\s+/g, " ").trim();

/**
 * What the two share: without the toplevel's "Error: " and a warning's name
 * ("Warning 8 [partial-match]:" is "Warning 8:" in Merlin), which they word alone.
 */
const words = (message: string) =>
  flat(message)
    .replace(/^Error: /, "")
    .replace(/^(Warning \d+) \[[a-z0-9-]+\]:/, "$1:");

interface Diagnostic {
  severity: number;
  message: string;
  range: { start: { line: number; character: number } };
}
const sev = (d: Diagnostic) => (d.severity === 1 ? "error" : "warning");
const where = (d: Diagnostic) => `${d.range.start.line + 1}:${d.range.start.character}`;

// The first toplevel variant: both toplevels are one compiler.
const s = await session(packageDir, manifest, 0);
const rows: string[][] = [];
const details: string[] = [];
try {
  for (const name of names) {
    await check(`${name.replace(/\.ml$/, "")} is reported`, async () => {
      const text = await readFile(new URL(name, dir), "utf8");
      const merlin = await s.published(s.open(text));
      const run = await s.produce("run", text);
      const toplevel = s.diagnosticsItem(run.items) ?? [];
      assert.ok(merlin.length + toplevel.length > 0, "neither says anything");
      const m = merlin[0];
      const t = toplevel[0];
      const same = m && t && words(m.message) === words(t.message);
      const verdict = !m
        ? "toplevel only"
        : !t
          ? "Merlin only"
          : same
            ? flat(m.message) === flat(t.message)
              ? "same"
              : "same but the prefix"
            : m.severity !== t.severity
              ? "other severity"
              : "other words";
      rows.push([
        name.replace(/\.ml$/, ""),
        m ? `${sev(m)} ${where(m)}` : "-",
        t ? `${sev(t)} ${where(t)}` : "-",
        verdict,
      ]);
      if (verdict !== "same" && verdict !== "same but the prefix")
        details.push(
          `${name}\n  Merlin:   ${m ? flat(m.message) : "-"}\n  toplevel: ${t ? flat(t.message) : "-"}`,
        );
    });
  }
} finally {
  await s.close();
}

const widths = [0, 1, 2, 3].map((i) => Math.max(...rows.map((r) => (r[i] ?? "").length), 7));
const line = (r: string[]) => r.map((c, i) => c.padEnd(widths[i] ?? 0)).join("  ");
console.log(`\n${line(["program", "Merlin", "toplevel", "messages"])}`);
for (const r of rows) console.log(line(r));
console.log(`\n${details.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
