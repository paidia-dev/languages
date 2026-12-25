/**
 * Whether the Rocq files that the logic packages export compile: each is given to the Rocq package,
 * as a reader pastes it, with the libraries that the export names beside Rocq's own. Run by
 * `checks.logic-rocq`, under Node.js:
 *
 *   node languages/logic/rocq.check.ts <logic> <linear-logic> <rocq>
 */
import { itemsToText, startPackage } from "@paidia/core/conformance";

const [logic, linear, rocq] = process.argv.slice(2);
if (!logic || !linear || !rocq)
  throw new Error("usage: rocq.check.ts <logic> <linear-logic> <rocq>");
const PATIENCE = { timeoutMs: 300_000 };

/** The cells whose proof is exported, and what the export says that its file needs. */
const CELLS: [dir: string, needs: string, cell: string][] = [
  [logic, "Rocq:", "((a -> b) -> a) -> a"],
  [logic, "Rocq:", "% fragment: intuitionistic\na \\/ b |- b \\/ a"],
  [linear, "NanoYalla", "A, A -o B |- B"],
  [linear, "rocq-deduxit", "% fragment: intuitionistic\nA, A -o B |- B"],
  [linear, "rocq-deduxit", "forall x. P(x) |- P(c)"],
];

let failed = 0;
const compiler = await startPackage(rocq, PATIENCE);
const packages = new Map(
  await Promise.all([logic, linear].map(async (dir) => [dir, await startPackage(dir)] as const)),
);
for (const [dir, needs, cell] of CELLS) {
  const pkg = packages.get(dir);
  if (!pkg) throw new Error(dir);
  const { items } = await pkg.produce(
    { output: "export", textDocument: { uri: pkg.open(cell) }, trigger: "demand" },
    PATIENCE,
  );
  const at = items.findIndex((item) => item.id === "export-rocq");
  const named = String(items[at - 1]?.data);
  const { text = "" } = (items[at]?.data ?? {}) as { text?: string };
  const compiled = await compiler.produce(
    { output: "run", textDocument: { uri: compiler.open(text) }, trigger: "run" },
    PATIENCE,
  );
  const ok = named.includes(needs) && text.includes("Qed.") && compiled.status === "ok";
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${cell.replace("\n", "; ")}`);
  if (!ok) console.log(`${named}${text}\n${compiled.status}: ${itemsToText(compiled.items)}`);
}
await Promise.all([compiler, ...packages.values()].map((pkg) => pkg.close()));
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
