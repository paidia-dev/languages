/**
 * Checks what a run does with Z3 itself. A hard problem does not look like a crash: a search past
 * the time limit or a memory limit answers `unknown` with its reason, the script goes on, and a run
 * that fills Z3's memory leaves the next one a fresh Z3. Scripts that run at once do not touch each
 * other, and leave the worker time for its messages. No answer or error is lost to a script's own
 * output channels, and a core shows what its names mean at its check-sat.
 * Run by the `smtlib-limits` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/smtlib/limits.check.ts <package-dir> <z3.wasm>
 */
import { readFile } from "node:fs/promises";
import { startPackage } from "@paidia/core/conformance";
import { loadEngine } from "./engine.ts";
import { LIMIT_MS } from "./messages.ts";

const [dir, wasm] = process.argv.slice(2);
if (!dir || !wasm) throw new Error("usage: limits.check.ts <package-dir> <z3.wasm>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

let failed = 0;
function report(name: string, ok: boolean, began: number, found: unknown) {
  if (!ok) failed++;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${name} (${Math.round(performance.now() - began)} ms)${ok ? "" : `: ${JSON.stringify(found).slice(0, 600)}`}`,
  );
}

const printed = (items: { kind: string; data?: unknown }[]) =>
  items
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => (i.data as { text: string }).text)
    .join("");

const produce = (uri: string, output: string, options = {}) =>
  pkg.produce(
    { output, textDocument: { uri }, trigger: "run" },
    { timeoutMs: 120_000, ...options },
  );

async function expect(name: string, text: string, status: string, want: RegExp, within: number) {
  const uri = pkg.open(text, { uri: "playground:///check/limits.smt2" });
  const began = performance.now();
  const result = await produce(uri, "run");
  const answers = printed(result.items);
  report(
    name,
    result.status === status && want.test(answers) && performance.now() - began < within,
    began,
    [result.status, answers],
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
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
  /^unknown\n; stopped at a limit the script sets\n$/,
  LIMIT_MS / 2,
);
await expect(
  "a search past a memory limit is unknown, and the script goes on",
  `(set-option :memory_high_watermark_mb 64)
(declare-fun f (Int) Int) (declare-fun g (Int Int) Int)
(assert (forall ((x Int)) (! (and
  (> (g (f x) x) (f x))
  (= (f (+ (f x) 1)) (+ (g x (f (+ x 1))) 2))
  (> (f (g (f x) (f (+ x 2)))) (f (g x (f x))))) :pattern ((f x)))))
(assert (> (f 0) 1))
(check-sat)
(echo "after")`,
  "ok",
  /^unknown\n; stopped at the memory limit\nafter\n$/,
  2 * LIMIT_MS,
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

await expect(
  "what a script sends to standard error is printed, and an error stays one",
  `(set-option :regular-output-channel "stderr")
(set-option :diagnostic-output-channel "stdout")
(echo "here")
(assert x)`,
  "error",
  /^here\n\(error "line 4 column 9: unknown constant x"\)\n$/,
  LIMIT_MS,
);

{
  // The package's own limit is 20 seconds: this asks Z3 itself, with a shorter one.
  const began = performance.now();
  const context = (await loadEngine(await readFile(wasm))).open("run");
  const doubled = Array.from({ length: 24 }, (_, i) => `(let ((s${i + 1} (str.++ s${i} s${i}))) `);
  const { text } = context.evaluate(
    `(simplify (let ((s0 "x")) ${doubled.join("")}s24${")".repeat(26)}`,
    100,
  );
  context.close();
  report(
    "the time limit holds for a script's first command",
    text.length > 0 && text.length < 2 ** 24,
    began,
    text.length,
  );
}
{
  // After the `pop`, `a` is another name: the second core has it as an assumption.
  const began = performance.now();
  const uri = pkg.open(
    `(set-option :produce-unsat-cores true)
(push) (assert (! (> 1 2) :named a)) (check-sat) (pop)
(declare-const a Bool) (assert (! (not a) :named b))
(check-sat-assuming (a))`,
    { uri: "playground:///check/popped.smt2" },
  );
  const { items } = await produce(uri, "core");
  const cores = items.flatMap((i) =>
    i.kind === "text/plain" ? [] : [(i.data as { rows: unknown }).rows],
  );
  report(
    "a core shows a name's own assertion, not one that a pop removed",
    JSON.stringify(cores) === '[[["a","(> 1 2)"]],[["a","assumed"],["b","(not a)"]]]',
    began,
    cores,
  );
}

/** `searches` hard problems of `ms` each, then one with the answer `x`. */
const long = (searches: number, ms: number, x: number) => `(set-option :timeout ${ms})
${CUBES.replace("(check-sat)", "(check-sat)\n".repeat(searches))}
(reset)
(declare-const x Int)
(assert (= x ${x}))
(check-sat)
(echo "${x}")`;
{
  const began = performance.now();
  const open = (searches: number, ms: number, x: number) =>
    pkg.open(long(searches, ms, x), { uri: `playground:///check/${x}.smt2` });
  const [first, second, third] = [open(10, 200, 1), open(5, 200, 2), open(60, 1000, 3)];
  const stop = new AbortController();
  const [one, two, three] = await Promise.all([
    produce(first, "run"),
    produce(second, "run"),
    produce(third, "run", { signal: stop.signal, onItems: () => stop.abort() }).catch(
      (error: Error) => error.name,
    ),
  ]);
  const elapsed = performance.now() - began;
  const models = await Promise.all([first, second].map((uri) => produce(uri, "model")));
  const answers = (searches: number, x: number) =>
    `${"unknown\n; stopped at a limit the script sets\n".repeat(searches)}sat\n${x}\n`;
  const values = models.map(({ items }) =>
    items.flatMap((i) => (i.kind === "text/plain" ? [] : (i.data as { rows: unknown }).rows)),
  );
  report(
    "three scripts at once, one of them stopped: it ends, the others give their answers and models",
    printed(one.items) === answers(10, 1) &&
      printed(two.items) === answers(5, 2) &&
      three === "AbortError" &&
      // Had it gone on, it would have searched for a second in each of the first script's turns.
      elapsed < 8000 &&
      JSON.stringify(values) === '[[["x","Int","1"]],[["x","Int","2"]]]',
    began,
    [elapsed, printed(one.items), printed(two.items), three, values],
  );
}
{
  // A request reaches the worker between two commands, however many scripts wait for a turn: the
  // others answer one command each at most before it. The searches are short, for the host gives a
  // stopped script a second to answer.
  const stop = new AbortController();
  let answered = 0;
  const begun = [1, 2, 3].map(
    (x) =>
      new Promise<void>((resolve) => {
        const uri = pkg.open(long(40, 100, x), { uri: `playground:///check/${x}.smt2` });
        const onItems = () => {
          answered++;
          resolve();
        };
        produce(uri, "run", { signal: stop.signal, onItems }).catch(() => {});
      }),
  );
  await Promise.all(begun);
  const uri = pkg.open("(check-sat)", { uri: "playground:///check/late.smt2" });
  const began = performance.now();
  const before = answered;
  let heard: { step: string; after: number } | undefined;
  const late = await produce(uri, "run", {
    onStep: (step: string) => {
      heard ??= { step, after: answered - before };
      stop.abort();
    },
  });
  report(
    "a script that starts while three others compute hears of it within a turn of each",
    heard?.step === "waiting for another script" &&
      heard.after <= 3 &&
      printed(late.items) === "sat\n",
    began,
    [heard, printed(late.items)],
  );
}

await pkg.close();
process.exit(failed === 0 ? 0 : 1);
