/**
 * Checks of the built package that the conformance kit does not make: the answers and verdicts of
 * a run in their order, verdicts before a schedule that never ends, the hidden setup, the e-graph
 * on its own and of a program that failed, a file refused, a worker that outlives egglog, one of
 * egglog's own programs whose schedules end by a condition, and a grammar that knows every command
 * the editor offers. Run by the `egglog-behaviour` check, under Node.js in the world the sandbox
 * frame gives a worker:
 *
 *   node languages/egglog/behaviour.check.ts <package-dir> <egglog's tests/web-demo/math.egg>
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";
import { lateLines } from "../late-lines.check.ts";
import type { Reference } from "./names.ts";

const [dir, math] = process.argv.slice(2);
if (!dir || !math) throw new Error("usage: behaviour.check.ts <package-dir> <math.egg>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** The status of an output, and its items as `<last part of the kind>: <data>`. */
async function produce(
  text: string,
  /** How many of its lines are the page's own, before the reader's. */
  firstLine = 0,
  output = "run",
) {
  const uri = pkg.open(text, { uri: "playground:///check/main.egg" });
  const result = await pkg.produce(
    { output, textDocument: { uri, text, firstLine }, trigger: "run" },
    { timeoutMs: 100_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const shown = result.items.map((i) => {
    const kind = /\w+(?:-ansi)?(?=\+json$|$)/.exec(i.kind)?.[0];
    return `${kind} ${JSON.stringify(i.data)}`;
  });
  return [result.status, ...shown].join("\n");
}

let failed = 0;
function expect(name: string, ok: boolean, got: string) {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${got}`);
  }
}

const order = await produce(
  "(relation edge (i64 i64))\n(edge 1 2)\n(print-size edge)\n(check (edge 1 2))\n(fail (check (edge 2 1)))\n(print-size edge)\n",
);
expect(
  "answers and verdicts come in the program's order",
  order ===
    [
      "ok",
      'x-ansi {"stream":"stdout","text":"1\\n"}',
      'verdicts [{"name":"(check (edge 1 2))","ok":true},{"name":"(fail (check (edge 2 1)))","ok":true}]',
      'x-ansi {"stream":"stdout","text":"1\\n"}',
    ].join("\n"),
  order,
);

const setup = "(datatype N (Z) (S N))\n(let $one (S (Z)))\n";
const hidden = await produce(`${setup}(extract $one)\n(extract $two)\n`, 2);
expect(
  "a hidden setup runs first and is not counted in places",
  hidden.startsWith('error\nx-ansi {"stream":"stdout","text":"(S (Z))\\n"}') &&
    hidden.includes('"start":{"character":9,"line":3}'),
  hidden,
);

const lines = await produce("(ruleset a)\n\n(check (= 1 1))\n(run b 1)\n", 2);
expect(
  "a place counts from the reader's first line",
  lines.includes("In 2:1-9 of main.egg: (run b 1)") &&
    lines.includes('"start":{"character":0,"line":3}'),
  lines,
);

const graph = await produce(`${setup}(S $one)\n`, 2, "graph");
expect(
  "the e-graph is an output of its own",
  graph.startsWith("ok\ngraph ") && graph.includes('"label":"N $one"'),
  graph,
);
const stopped = await produce(`${setup}(S $one)\n(check (= $one (Z)))\n`, 2, "graph");
expect(
  "a program that fails still has the e-graph it had made",
  stopped.startsWith("error\ngraph ") && stopped.includes("Check failed"),
  stopped,
);

const file = await produce('(relation r (i64))\n(input r "/etc/hosts")\n');
expect("a file is refused at its place", /^error\n.*IO error/s.test(file), file);

const panic = await produce('(datatype M (A))\n(A)\n(rule ((A)) ((panic "stop here")))\n(run 1)\n');
expect("a program's own panic is an error", /^error\n.*stop here/s.test(panic), panic);
const after = await produce("(print-size)\n(datatype M (A))\n(A)\n(extract (A))\n");
expect("the next run is not touched by it", /^ok\n.*\(A\)/s.test(after), after);

const endless =
  "(datatype N (Num i64))\n(rewrite (Num x) (Num (+ x 1)))\n(Num 0)\n(print-size Num)\n(check (Num 0))\n(run-schedule (saturate (run)))\n";
const uri = pkg.open(endless, { uri: "playground:///check/endless.egg" });
let shown = "";
const ended = await pkg
  .produce(
    { output: "run", textDocument: { uri }, trigger: "run" },
    { timeoutMs: 4000, onItems: (items) => (shown += JSON.stringify(items)) },
  )
  .then(
    () => "it ended",
    (error) => String(error),
  );
expect(
  "a verdict before a schedule that never ends shows",
  /took longer/.test(ended) && shown.includes("(check (Num 0))"),
  `${ended} ${shown}`,
);

const facts = Array.from({ length: 250 }, (_, i) => `(e ${i})\n`).join("");
const late = await lateLines(
  pkg,
  [
    `(relation e (i64)) (relation step (i64)) (relation loss (i64))\n${facts}(step 1) (loss 1) (loss 2)`,
    ..."(print-size e)|".repeat(600).split("|"),
    // Each asks for a sum that is not there, of all of three and of five numbers.
    "(fail (check (e a) (e b) (e c) (= (+ a (+ b c)) -1)))",
    "(print-size step)",
    "(print-size loss)",
    "(check (e a) (e b) (e c) (e d) (e f) (= (+ a (+ b (+ c (+ d f)))) -1))",
  ].join("\n"),
  600,
  "2",
);
expect("one that printed much and then checks shows each answer as it comes", late === "1 2", late);

const proofs = await produce(await readFile(math, "utf8"));
expect("a schedule ends at its goal", /^ok\n/.test(proofs), proofs.slice(-600));

const deep = `(datatype N (Z) (S N))\n${"(S ".repeat(200_000)}(Z)${")".repeat(200_000)}\n`;
const spent = await produce(deep, 0, "graph");
expect(
  "a program that egglog does not survive says so, and has no e-graph",
  /^error\nplain "There is no e-graph.*out of memory or stack/s.test(spent),
  spent.slice(0, 600),
);

const reference = JSON.parse(await readFile(join(dir, "reference.json"), "utf8")) as Reference;
const grammar = JSON.parse(await readFile(join(dir, "egglog.tmLanguage.json"), "utf8")) as {
  repository: Record<string, { match?: string }>;
};
const words = ["declaration", "command"].map((n) => new RegExp(grammar.repository[n]?.match ?? ""));
const missing = Object.keys(reference.commands).filter(
  (name) => !words.some((w) => w.exec(`(${name})`)?.[1] === name),
);
expect("the grammar knows every command", missing.length === 0, missing.join(" "));

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
