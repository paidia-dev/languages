/**
 * Checks of the built package that the conformance kit does not make: the reader's input and
 * arguments, the hidden setup, an error's place and calls, endless results, two runs apart from
 * each other, and an editor that runs nothing of the document. Run by the `clojure-behaviour`
 * check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/clojure/behaviour.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["lsp", "outputs"], variant: 0 });
const uri = "playground:///check/main.clj";

/** The status of a run and its items, each stream or kind before its text. */
async function run(text: string, given: { stdin?: string; argv?: string[]; setup?: string } = {}) {
  const { setup, ...input } = given;
  pkg.open(text, { uri });
  const result = await pkg.produce(
    {
      output: "run",
      textDocument: { uri },
      trigger: "run",
      ...input,
      ...(setup ? { context: [{ name: "setup", role: "setup" as const, text: setup }] } : {}),
    },
    { timeoutMs: 60_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const shown = [result.status as string];
  let last: string | undefined;
  for (const { kind, data } of result.items) {
    if (kind !== "text/x-ansi") {
      shown.push(typeof data === "string" ? `value ${data}` : JSON.stringify(data));
      last = undefined;
      continue;
    }
    // What a stream gets may come in pieces.
    const { stream, text } = data as { stream: string; text: string };
    if (stream === last) shown.push(`${shown.pop()}${text}`);
    else shown.push(`${stream} ${text}`);
    last = stream;
  }
  return shown.join("\n");
}

let opened = 0;
/** What the editor marks: each error's message and the text it is at. */
async function errors(text: string) {
  const uri = `playground:///check/${opened++}.clj`;
  pkg.open(text, { uri });
  const found = await pkg.diagnostics(uri);
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  return found
    .map(({ message, range }) => `${range.start.line + 1}:${range.start.character + 1} ${message}`)
    .join("\n");
}

let failed = 0;
function expect(name: string, got: string, want: string | RegExp) {
  if (typeof want === "string" ? got === want : want.test(got)) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}:\n${got}\n--- wanted\n${want}`);
  }
}

expect(
  "input and arguments reach the program",
  await run("(prn (read-line) (read) (slurp *in*) *command-line-args*)", {
    stdin: "a line\n{:a 1} rest\nend",
    argv: ["one", "two words"],
  }),
  'ok\nstdout "a line" {:a 1} " rest\\nend" ("one" "two words")\n',
);
expect(
  "the end of the input is nil, and *err* a stream of its own",
  await run("(prn (read-line))\n(binding [*out* *err*] (println :err))"),
  "ok\nstdout nil\n\nstderr :err\n",
);
expect(
  "an error has its place, its data and the program's calls",
  await run(
    '(defn half [x] (if (odd? x)\n                 (throw (ex-info "odd" {:x x}))\n                 (/ x 2)))\n(half 3)\n',
  ),
  /^error\nstderr main\.clj:2:18: odd\n\{:x 3\}\n {2}at user\/half \(main\.clj:2:18\)\n {2}at user \(main\.clj:4:1\)\n\n\[\{"range":\{"start":\{"line":1,"character":17\}/,
);
expect(
  "a hidden setup runs first, and is not in the document",
  await run("(println (twice 4))\n(setup-fails)", { setup: "(defn twice [x] (* 2 x))\n" }),
  /^error\nstdout 8\n\nstderr main\.clj:2:2: Unable to resolve symbol: setup-fails/,
);
expect(
  "an endless result shows its start",
  await run("(iterate inc 1)"),
  /^ok\nvalue \(1 2 3 .* 100 \.\.\.\)\n$/,
);
expect(
  "a definition shows nothing, and the next run does not know it",
  `${await run("(def kept 1)")}; ${await run("kept")}`,
  /^ok; error\nstderr main\.clj:1:1: Unable to resolve symbol: kept/,
);
expect(
  "what a value is, as Clojure says it",
  await run("(defrecord P [x])\n(println (->P 1) (type (->P 1)) inc (type 1))"),
  "ok\nstdout #user.P{:x 1} user.P #object[Function] #object[Number]\n",
);

expect(
  "every unknown name is an error, at its place",
  await errors("(defn f [x] (+ x yy))\n(println (f 1))\n(g 2)\n"),
  "1:18 Unable to resolve symbol: yy\n3:2 Unable to resolve symbol: g",
);
expect(
  "the editor runs nothing: no definition, metadata, type or macro of the document's",
  await errors(
    [
      '(def a (throw (js/Error. "ran")))',
      '(def ^{:doc (throw (js/Error. "ran"))} b 1)',
      '(defrecord ^{:doc (throw (js/Error. "ran"))} R [x])',
      '(require (throw (js/Error. "ran")))',
      '(defmacro m [] (throw (js/Error. "ran")))',
      "(m)",
      "(while true)",
    ].join("\n"),
  ),
  "",
);
expect(
  "a name that a macro of the document may define is not an error",
  await errors("(defmacro make [n] `(def ~n 1))\n(make one)\n(println one)\n(println (inc))\n)"),
  "5:1 Unmatched delimiter: )",
);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
