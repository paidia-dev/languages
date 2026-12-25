/**
 * Checks of the built package that the conformance kit does not make: the reader's input and
 * arguments, hidden lines, warnings, an error's place and calls, endless results, promises and
 * timers, runs apart from each other, and an editor that runs nothing of the document. Run by the
 * `clojurescript-behaviour` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/clojurescript/behaviour.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";
import { lateLines } from "../late-lines.check.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["lsp", "outputs"], variant: 0 });

let opened = 0;
interface Given {
  stdin?: string;
  argv?: string[];
  /** How many lines of the text are the page's own, before the reader's. */
  firstLine?: number;
}

/** The status of a run and its items, each stream or kind before its text. */
async function run(text: string, { firstLine = 0, ...input }: Given = {}) {
  const uri = `playground:///run/${opened++}.cljs`;
  pkg.open(text, { uri });
  const result = await pkg.produce(
    {
      output: "run",
      textDocument: { uri, text, firstLine },
      trigger: "run",
      ...input,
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

/** What the editor marks: each problem's message and place, from its severity 1, 2 or 4. */
async function marks(text: string) {
  const uri = `playground:///check/${opened++}.cljs`;
  pkg.open(text, { uri });
  const found = await pkg.diagnostics(uri);
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  return found
    .map(
      ({ message, range, severity }) =>
        `${severity} ${range.start.line + 1}:${range.start.character + 1} ${message}`,
    )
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
  await run('(prn (js/prompt "Name?") (js/prompt) (js/prompt) *command-line-args*)', {
    stdin: "a line\nthe last\n",
    argv: ["one", "two words"],
  }),
  'ok\nstdout Name?\n"a line" "the last" nil ("one" "two words")\n',
);
expect(
  "the compiler's warnings come first, on stderr",
  await run('(defn f [x] x)\n(println (f 1 2) (+ 1 "a"))'),
  [
    "ok",
    "stderr main.cljs:2:10: warning: Wrong number of args (2) passed to cljs.user/f",
    "main.cljs:2:18: warning: cljs.core/+, all arguments must be numbers, got [number string] instead",
    "",
    "stdout 1 1a",
    "",
  ].join("\n"),
);
expect(
  "an error has its place, its data and the program's calls",
  await run(
    '(defn half [x] (if (odd? x)\n                 (throw (ex-info "odd" {:x x}))\n                 (/ x 2)))\n(half 3)\n',
  ),
  /^error\nstderr main\.cljs:2:26: odd\n\{:x 3\}\n {2}at cljs\.user\/half \(main\.cljs:2:26\)\n {2}at main\.cljs:4:2\n\n\[\{"range":\{"start":\{"line":1,"character":25\}/,
);
expect(
  "and its causes, of ex-info and of JavaScript, each with its place",
  await run(
    '(defn inner [] (throw (ex-info "inner" {:b 2} (js/Error. "first"))))\n(try (inner)\n  (catch :default e\n    (throw (ex-info "outer" {:a 1} e))))\n',
  ),
  /^error\nstderr main\.cljs:4:13: outer\n\{:a 1\}\n(?: {2}at .*\n)*caused by main\.cljs:1:24: inner\n\{:b 2\}\ncaused by main\.cljs:1:47: first\n\n/,
);
expect(
  "the browser's console prints ClojureScript's values as prn does, and JavaScript's as Node.js",
  await run(
    '(js/console.log "a" {:n [1 "%s"]} #js {:b 1})\n(js/console.log {:s "%d"} 7)\n(js/console.error (ex-info "no" {:k 1}))\nnil',
  ),
  /^ok\nstdout a \{:n \[1 "%s"\]\} \{ b: 1 \}\n\{:s "%d"\} 7\n\nstderr #error \{:message "no", :data \{:k 1\}\}/,
);
expect(
  "in each of its methods",
  await run(
    `(def v {:a 1})
(js/console.dir v)
(js/console.dir "s")
(js/console.group v)
(js/console.info v)
(js/console.groupEnd)
(js/console.table [v])
(js/console.table #js [v #js {:b v}])
(js/console.trace v)
(js/console.assert false v)
nil`,
  ),
  [
    "ok",
    "stdout {:a 1}",
    "'s'",
    "{:a 1}",
    "  {:a 1}",
    "[{:a 1}]",
    "",
    '{"columns":["(index)","b","Values"],"rows":[[0,null,"{:a 1}"],[1,"{:a 1}",null]]}',
    "stderr Trace: {:a 1}",
    "Assertion failed: {:a 1}",
    "",
  ].join("\n"),
);
expect(
  "and as a macro runs",
  await run("(defmacro m [] (js/console.log {:a 1}) 1)\n(println (m))"),
  "ok\nstderr {:a 1}\n\nstdout 1\n",
);
expect(
  "causes in a circle are told once",
  await run(
    '(def e (js/Error. "a"))\n(set! (.-cause e) (js/Error. "b" #js {:cause e}))\n(throw e)',
  ),
  /^error\nstderr [^\n]*: a\n(?: {2}at .*\n)*caused by [^\n]*: b\ncaused by \[Circular\]\n\n/,
);
expect(
  "a table larger than a message is cut, and the program goes on",
  await run(
    `(js/console.table (to-array (repeat 300000 "${"text ".repeat(11)}")))\n(println "after")`,
  ),
  /\nstdout \.\.\. \d+ more rows\nafter\n$/,
);
expect(
  "console.table draws a table",
  await run('(js/console.table (clj->js [{:name "a" :n 1}]))\nnil'),
  'ok\n{"columns":["(index)","name","n"],"rows":[[0,"a",1]]}',
);
expect(
  "a program with an error does not run",
  await run("(println 1)\n(let [x] x)"),
  /^error\nstderr main\.cljs:2:1: .*even number.*\n\n\[\{"range":\{"start":\{"line":1,"character":0\}/,
);
expect(
  "lines count from the reader's first, in errors, warnings and test reports",
  await run(
    [
      "(ns hidden (:require [cljs.test :refer [deftest is run-tests]]))",
      "(defn twice [x] (* 2 x))",
      "(deftest t (is (= 5 (twice 2))))",
      "(run-tests)",
      "(twice)",
      "(throw (js/Error. (str (twice 4))))",
    ].join("\n"),
    { firstLine: 2 },
  ),
  /^error\nstderr main\.cljs:3:1: warning: Wrong [\s\S]*FAIL in \(t\) \(main\.cljs:1:16\)[\s\S]*stderr main\.cljs:4:8: 8\n\n\[\{"range":\{"start":\{"line":5,/,
);
expect(
  "an error in a hidden line is one of the setup's, and has no mark",
  await run('(defn check [x] (when x (throw (js/Error. "no"))))\n\n(println 1)\n(check 2)\n', {
    firstLine: 2,
  }),
  "error\nstdout 1\n\nstderr setup.cljs:1:32: no\n  at cljs.user/check (setup.cljs:1:32)\n  at main.cljs:2:2\n",
);
expect(
  "the hidden lines run first, and are not counted",
  await run("(defn twice [x] (* 2 x))\n(println (twice 4))\n(gone)", { firstLine: 1 }),
  /^error\nstderr main\.cljs:2:2: warning: Use of undeclared Var cljs\.user\/gone\n\nstdout 8\n/,
);
expect(
  "a value of the hidden lines is not shown",
  [
    await run("(* 2 21)\n; nothing yet\n", { firstLine: 1 }),
    await run("(* 2 21)\n(* 2 4)\n", { firstLine: 1 }),
  ].join("; "),
  "ok; ok\nvalue 8\n",
);
expect(
  "an endless result shows its start",
  await run("(iterate inc 1)"),
  /^ok\nvalue \(1 2 3 .* 100 \.\.\.\)\n$/,
);
expect(
  "an error whose data, stack or message cannot be read is told without it",
  [
    await run('(println 1)\n(throw (ex-info "x" {:a (map #(throw (js/Error. "inner")) [1])}))'),
    ...(await Promise.all(
      ["stack", "message"].map((key) =>
        run(
          `(throw (js/Object.defineProperty (js/Error. "y") "${key}" #js {:get #(throw (js/Error. "no"))}))`,
        ),
      ),
    )),
  ].join("; "),
  /^error\nstdout 1\n\nstderr main\.cljs:2:9: x\nThe error's data cannot be printed\.\n[^;]*; error\nstderr main\.cljs:1:1: y\n[^;]*; error\nstderr main\.cljs:1:1: An error that cannot be printed\n/,
);
expect(
  "the run waits for the last form's promise and for timers, and drops what comes later",
  await run(
    [
      "(defn after [ms] (js/Promise. (fn [done] (js/setTimeout done ms))))",
      '(js/setInterval #(print "never") 1000)',
      "(defn ^:async main []",
      "  (await (after 20))",
      '  (println "one")',
      "  (await (after 20))",
      '  (println "two"))',
      "(main)",
    ].join("\n"),
  ),
  "ok\nstdout one\ntwo\n\nstderr The run ended with an interval still set, which it does not wait for.\n\nvalue #object[Promise [object Promise]]\n",
);
expect(
  "an error in a promise that nothing handles or in a timer ends the run at its place",
  (
    await Promise.all([
      run(
        "(defn ^:async f []\n  (await 1)\n  (.nope js/Math))\n(def p (f))\n(defn g [] (f) 1)\n(g)",
      ),
      run('(def p (js/Promise.reject\n  (js/Error. "said")))\n1'),
      run('(js/setTimeout\n  (fn [] (throw (js/Error. "late"))) 1)\n1'),
    ])
  ).join("\n"),
  /^error\nstderr main\.cljs:3:\d+: TypeError: [\s\S]*error\nstderr main\.cljs:2:3: said\n[\s\S]*error\nstderr main\.cljs:2:17: late\n/,
);

expect(
  "a run knows nothing of the one before, and cannot change it: names, js/Math, the console",
  `${await run("(def kept 1)\n(set! (.-sqrt js/Math) (fn [_] 7))\n(enable-console-print!)\n(set! js/globalThis.gone 1)\n(println (Math/sqrt 4))")}${await run("(println (Math/sqrt 4) js/globalThis.gone (exists? js/postMessage))\n(println kept)")}`,
  "ok\nstdout 7\nok\nstderr main.cljs:2:10: warning: Use of undeclared Var cljs.user/kept\n\nstdout 2 nil false\nnil\n",
);
const shape = "(defprotocol Shape (area [_]))\n";
const dates =
  "(println (inst? (js/Date.)) (= 2 (count (sort [(js/Date. 2) (js/Date. 1)]))) (= (js/Date. 1) (js/Date. 1)))";
expect(
  "what a run writes on JavaScript's own types is gone with it",
  `${await run(`${shape}(extend-type js/Date Shape (area [_] 1))\n(extend-type js/Map ICounted (-count [_] 42))\n(println (area (js/Date.)) (count (js/Map.)))`)}${await run(`${shape}(println (for [f [#(area (js/Date.)) #(count (js/Map.))]] (try (f) (catch :default _ "none"))))`)}`,
  "ok\nstdout 1 42\nok\nstdout (none none)\n",
);
expect(
  "and no program that runs beside it sees them",
  (
    await Promise.all(
      [30, 1].map((ms) =>
        run(
          `${shape}(extend-type js/Date Shape (area [_] ${ms}))\n(js/setTimeout #(do (println (area (js/Date.))) ${dates}) ${ms})\nnil`,
        ),
      ),
    )
  ).join(""),
  "ok\nstdout 30\ntrue true true\nok\nstdout 1\ntrue true true\n",
);
expect(
  "nor does the next compiler, made for a program with a macro, take them from it",
  `${await run(`(defmacro m [] (set! (.-kept js/Object) 1) (extend-type js/Date ICounted (-count [_] 9)) (count (js/Date.)))\n(println (m))\n(js/setTimeout #(do ${dates} (.nope js/Math)) 400)\nnil`)}${await run("(defmacro m [] (str (.-kept js/Object)))\n(println (m))")}`,
  /^error\nstdout 9\ntrue true true\n\nstderr main\.cljs:3:\d+: TypeError: [\s\S]*ok\nstdout \n$/,
);
expect(
  "two runs at once keep apart",
  (
    await Promise.all(
      ["a", "b"].map((name) =>
        run(
          `(def x "${name}")\n(defmacro m [] "${name}")\n(js/setTimeout #(println x (m)) 20)\n(js/setTimeout #(println x) 40)\nnil`,
        ),
      ),
    )
  ).join(""),
  "ok\nstdout a a\na\nok\nstdout b b\nb\n",
);
expect(
  "what a macro prints as it runs comes first",
  await run('(defmacro m [] (println "x") (js/console.log "y") 1)\n(println (m))'),
  "ok\nstderr x\ny\n\nstdout 1\n",
);
expect(
  "a macro of the program runs as it is compiled, and one that needs the program's functions says so",
  `${await run("(ns a.b)\n(defmacro twice [x] `(do ~x ~x))\n(defmacro both [x] `(twice (print ~x)))\n(both 1)")}\n${await run("(defn help [x] x)\n(defmacro m [x] (help x))\n(m 1)")}`,
  /^ok\nstdout 11\nerror\nstderr main\.cljs:2:18: A macro cannot use help: /,
);

expect(
  "a spec instruments a function, and a definition keeps its test",
  await run(
    [
      "(ns app (:require [cljs.spec.alpha :as s] [cljs.spec.test.alpha :as st]))",
      '(defn half "Of a number." {:test #(assert (= 2 (half 4)))} [x] (/ x 2))',
      "(println (test half))",
      "(s/fdef half :args (s/cat :x number?))",
      "(println (st/instrument `half) (st/instrument (st/enumerate-namespace 'app)))",
      '(half "4")',
    ].join("\n"),
  ),
  /^error\nstdout :ok\n\[app\/half\] \[app\/half\]\n\nstderr main\.cljs:\d+:\d+: Call to #'app\/half did not conform to spec\./,
);
expect(
  "an unclosed form names its line as the reader counts",
  await run("(let [x 1]\n\n(println 1)", { firstLine: 2 }),
  /starting at line 1 of setup\.cljs/,
);

/** How the run of a program that never ends does, how many lines it printed, and the run after it. */
async function endless(text: string) {
  const uri = pkg.open(text, { uri: `playground:///run/${opened++}.cljs` });
  let printed = "";
  const onItems = (items: { data?: unknown }[]) => {
    for (const { data } of items) printed += (data as { text: string }).text;
  };
  const ended = await pkg
    .produce({ output: "run", textDocument: { uri }, trigger: "run" }, { timeoutMs: 3000, onItems })
    .then(
      () => "an answer",
      (error: { code?: string }) => error.code,
    );
  return `${ended} ${printed.split("\n").length - 1} ${await run("1")}`;
}
expect(
  "a program that never ends shows all it printed before",
  await endless("(dotimes [i 1000] (println i))\n(while true)\n"),
  "timeout 1000 ok\nvalue 1\n",
);
expect(
  "one that printed much and then computes shows each line as it prints it",
  await lateLines(
    pkg,
    [
      "(dotimes [i 10600] (println i))",
      "(let [start (js/Date.now)] (while (< (- (js/Date.now) start) 500)))",
      '(println "step")',
      '(println "loss")',
      "(while true)",
    ].join("\n"),
    10_600,
  ),
  "step loss",
);
expect(
  "and one that prints without end is stopped too, by its time or by the host's bound on lines",
  await endless("(while true (println 1))"),
  /^(timeout|output-too-long) \d{4,} ok\nvalue 1\n$/,
);
expect(
  "to call a number is an error before the run",
  await run("(println 1)\n(5)\n"),
  /^error\nstderr main\.cljs:2:1: Can't call a number\n/,
);

expect(
  "every unknown name is marked, at its place, and so is a wrong number of arguments",
  await marks("(defn f [x] (+ x yy))\n(println (f 1 2))\n(g 2)\n"),
  [
    "2 1:18 Use of undeclared Var cljs.user/yy",
    "2 2:10 Wrong number of args (2) passed to cljs.user/f",
    "2 3:2 Use of undeclared Var cljs.user/g",
  ].join("\n"),
);
expect(
  "the editor goes on after an error in a form",
  await marks("(defn f [x] (let [y] y))\n(f 1)\n(g)\n(h"),
  /^1 1:13 .*\n2 3:2 Use of undeclared Var cljs\.user\/g\n1 4:\d+ .*EOF/,
);
expect(
  "the editor runs nothing: no definition, metadata, type or macro of the document's",
  await marks(
    [
      '(def a (throw (js/Error. "ran")))',
      '(def ^{:doc (throw (js/Error. "ran"))} b 1)',
      '(defrecord ^{:doc (throw (js/Error. "ran"))} R [x])',
      '(defprotocol P :extend-via-metadata (throw (js/Error. "ran")))',
      '(defmacro m [] (throw (js/Error. "ran")))',
      "(m)",
      "(while true)",
    ].join("\n"),
  ),
  "",
);
expect(
  "a name that a macro of the document may define is no error, and a hint says why",
  await marks(
    "(defmacro make [n] `(def ~n 1))\n(make one)\n(println one)\n(println two)\n(println (inc))\n)",
  ),
  /^4 3:10 A macro of this document may define one\..*\n1 5:10 Wrong number of args \(0\) passed to cljs\.core\/inc\n1 6:1 Unmatched delimiter \)\.$/,
);
expect(
  "after a macro that defines nothing, unknown names are marked",
  await marks("(defmacro unless [c x] `(when-not ~c ~x))\n(unless 1 (println a))\n(println b)"),
  "2 3:10 Use of undeclared Var cljs.user/b",
);

const uri = pkg.open("(defn f [name] name)\n(let [area 1 name (name :a)]\n  (println name))\n");
const hovers = [];
for (const [line, character] of [
  [0, 16],
  [1, 14],
  [1, 20],
  [2, 12],
  [2, 4],
])
  hovers.push(
    await pkg.request("textDocument/hover", {
      textDocument: { uri },
      position: { line, character },
    }),
  );
expect(
  "a name that a form around the cursor binds has no hover of another",
  hovers.map((h) => /cljs\.core\/\w+/.exec(JSON.stringify(h))?.[0] ?? "none").join(" "),
  "none none none none cljs.core/println",
);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
