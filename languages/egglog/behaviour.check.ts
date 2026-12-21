/**
 * Checks of the built package that the conformance kit does not make: the answers and verdicts of
 * a run in their order, the hidden setup, the e-graph on its own and of a program that failed, a
 * file refused, a worker that outlives a panic, and a grammar that knows every command the editor
 * offers. Run by the `egglog-behaviour` check, under Node.js in the world the sandbox frame gives
 * a worker:
 *
 *   node languages/egglog/behaviour.check.ts <package-dir>
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";
import type { Reference } from "./names.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** The status of an output, and its items as `<last part of the kind>: <data>`. */
async function produce(
  text: string,
  context: { name: string; role: "setup"; text: string }[] = [],
  output = "run",
) {
  const uri = pkg.open(text, { uri: "playground:///check/main.egg" });
  const result = await pkg.produce(
    { output, textDocument: { uri }, trigger: "run", context },
    { timeoutMs: 60_000 },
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

const setup = [
  { name: "setup", role: "setup" as const, text: "(datatype N (Z) (S N))\n(let $one (S (Z)))" },
];
const hidden = await produce("(extract $one)\n(extract $two)\n", setup);
expect(
  "a hidden setup runs first and is not counted in places",
  hidden.startsWith('error\nx-ansi {"stream":"stdout","text":"(S (Z))\\n"}') &&
    hidden.includes('"start":{"character":9,"line":1}'),
  hidden,
);

const graph = await produce("(S $one)\n", setup, "graph");
expect(
  "the e-graph is an output of its own",
  graph.startsWith("ok\ngraph ") && graph.includes('"label":"N $one"'),
  graph,
);
const stopped = await produce("(S $one)\n(check (= $one (Z)))\n", setup, "graph");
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
