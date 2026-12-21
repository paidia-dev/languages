/**
 * Checks that a hard problem does not look like a crash: a search past Z3's time or memory
 * limit answers `unknown` with its reason, the script goes on, and the next run is a fresh one.
 * Run by the `smtlib-limits` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/smtlib/limits.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";
import { LIMIT_MS } from "./messages.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: limits.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

let failed = 0;
async function expect(name: string, text: string, status: string, want: RegExp, within: number) {
  const uri = pkg.open(text, { uri: "playground:///check/limits.smt2" });
  const began = performance.now();
  const result = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run" },
    { timeoutMs: 120_000 },
  );
  const elapsed = performance.now() - began;
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const printed = result.items
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => (i.data as { text: string }).text)
    .join("");
  const ok = result.status === status && want.test(printed) && elapsed < within;
  if (!ok) failed++;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${name} (${Math.round(elapsed)} ms)${ok ? "" : `: ${result.status} ${JSON.stringify(printed.slice(0, 500))}`}`,
  );
}

/** Whether 114 is a sum of three cubes: nobody knows. */
const CUBES = `(declare-const x Int) (declare-const y Int) (declare-const z Int)
(assert (= (+ (* x x x) (* y y y) (* z z z)) 114))
(check-sat)
`;

await expect(
  "a search past the package's time limit is unknown, and the script goes on",
  `${CUBES}(echo "after")`,
  "ok",
  new RegExp(`^unknown\n; stopped at the time limit of ${LIMIT_MS / 1000} seconds\nafter\n$`),
  2 * LIMIT_MS,
);
await expect(
  "the script's own limit, when it is shorter",
  `(set-option :timeout 500)\n${CUBES}`,
  "ok",
  /^unknown\n; stopped at the script's :timeout\n$/,
  LIMIT_MS / 2,
);
await expect(
  "a term too large for the memory ends the run with an error that says so",
  `(define-fun s0 () String "${"x".repeat(1024)}")
${Array.from({ length: 24 }, (_, i) => `(define-fun s${i + 1} () String (str.++ s${i} s${i}))`).join("\n")}
(simplify s24)
`,
  "error",
  /out of memory/,
  4 * LIMIT_MS,
);
await expect(
  "the run after it is a fresh one",
  "(declare-const x Int)\n(assert (> x 1))\n(check-sat)",
  "ok",
  /^sat\n$/,
  LIMIT_MS,
);

await pkg.close();
process.exit(failed === 0 ? 0 : 1);
