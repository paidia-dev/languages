/**
 * Checks what two playgrounds on one page do to each other, and what the page adds to the code.
 * Run by the `abella-steps` check, under Node.js in the world the sandbox frame gives a worker,
 * in both variants:
 *
 *   node languages/abella/steps.check.ts <package-dir>
 *
 * - Runs of two documents at the same time each give their own answer; so does a run after one
 *   that was stopped in the middle of a command, and after one that filled the stack.
 * - What the commands before it printed is shown while a long one runs.
 * - A command without end is named while the reader types, and does not hold the editor.
 * - The files beside the code are found, also by the editor's side once a run brought them; a
 *   fault in one is told with the file's name.
 * - What a run says at its end, of what was proved, skipped or left out.
 * - Hidden lines are not counted, and what they hold is not shown.
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: steps.check.ts <package-dir>");

interface Position {
  line: number;
  character: number;
}
interface Diagnostic {
  range: { start: Position };
  severity?: number;
  message: string;
}

/** An addition whose answers name the document they are of. */
const sums = (zero: string, n: number) =>
  `Kind nat type.
Type ${zero} nat.
Type s nat -> nat.
Define plus : nat -> nat -> nat -> prop by
  plus ${zero} N N ;
  plus (s M) N (s K) := plus M N K.
Query plus M N ${"(s ".repeat(n)}${zero}${")".repeat(n)}.
`;

/** What Abella answers: as many of the sums as its depth of search, 5, reaches. */
const found = (zero: string, n: number) => {
  const s = (k: number) => (k === 0 ? zero : k === 1 ? `s ${zero}` : `s^${k} ${zero}`);
  const answers = [0, 1, 2, 3, 4].map((m) => `Found solution:\nM = ${s(m)}\nN = ${s(n - m)}\n`);
  return `${answers.join("")}No more solutions.\nChecked.\n`;
};

const PEANO = "Kind nat type.\nType z nat.\nType s nat -> nat.\n";
/** Two ways at each level: 2 to the 400 steps, and no more than 400 deep. */
const ENDLESS = `${PEANO}Define p : nat -> prop by
  p N := p (s N) ;
  p N := p (s (s N)).
Theorem endless : p z.
search 400.
`;
/** What a run says last. */
const ENDS: [text: string, said: string][] = [
  ["", "Checked.\n"],
  ["Kind nat type.\n", "Checked.\n"],
  ["Theorem a : true. search.\nTheorem b : true. search.\n", "Checked. 2 theorems proved.\n"],
  [
    "Theorem a : true. search. Quit.\nTheorem b : false. search.\n",
    "Checked up to Quit. 1 theorem proved.\n",
  ],
  ["Theorem a : false. skip.\n", "Checked.\nThere were skips in these theorem(s): a\n"],
  ["Theorem a : false. abort.\n", "Checked.\n"],
];
/** A term deeper than any stack. */
const DEEP = `${PEANO}Theorem deep : ${"s (".repeat(30_000)}z${")".repeat(30_000)} = z.\n`;

let failed = 0;
function expect(name: string, ok: boolean, got: unknown) {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: got ${JSON.stringify(got)}`);
  }
}

for (const variant of [0, 1]) {
  const pkg = await startPackage(dir, { variant });
  const name = (text: string) => `${variant === 0 ? "wasm" : "js"}: ${text}`;

  const textOf = (items: { kind: string; data: unknown }[]) =>
    items.flatMap((i) => (typeof i.data === "string" ? [i.data] : [])).join("");
  const problemsOf = (items: { kind: string; data: unknown }[]) =>
    items.flatMap((i) => (i.kind.includes("diagnostics") ? (i.data as Diagnostic[]) : []));
  type Params = Omit<Parameters<typeof pkg.produce>[0], "textDocument" | "trigger">;
  const produce = (uri: string, params: Params, options: Parameters<typeof pkg.produce>[1] = {}) =>
    pkg.produce(
      {
        textDocument: { uri },
        trigger: params.output === "run" ? "run" : "demand",
        ...params,
      },
      options,
    );
  /** Whether a run of `sums` shows its own answers and nothing else. */
  const answers = async (zero: string, n: number, timeoutMs = 60_000) => {
    const uri = pkg.open(sums(zero, n));
    const { status, items } = await produce(uri, { output: "run" }, { timeoutMs });
    const got = textOf(items);
    return { ok: status === "ok" && got === found(zero, n), got };
  };

  const both = await Promise.all([answers("zero", 30), answers("nought", 40)]);
  expect(
    name("two documents at once"),
    both.every((a) => a.ok),
    both,
  );

  // Stop, in the middle of a command: the host starts the worker again, once the output's time is
  // over. The editor's side is done with the text first, or the stop would come before the run.
  const query = pkg.open(ENDLESS.replace("Theorem", "Query X = z.\nTheorem"));
  await pkg.diagnostics(query);
  const stop = new AbortController();
  let shown = "";
  const options = {
    signal: stop.signal,
    timeoutMs: 4000,
    onItems: (items: Parameters<typeof textOf>[0]) => {
      shown += textOf(items);
      setTimeout(() => stop.abort(), 500);
    },
  };
  const stopped = await produce(query, { output: "run" }, options).then(
    () => "ended",
    () => "stopped",
  );
  expect(name("a run is stopped"), stopped === "stopped", stopped);
  expect(name("what it printed before is there"), shown.includes("X = z"), shown);
  const after = await answers("zero", 30, 20_000);
  expect(name("a run after it"), after.ok, after);

  // The editor's side gives up on the command, and says so.
  const typed = await pkg.diagnostics(pkg.open(`${ENDLESS}% again\n`));
  expect(
    name("a command without end, while typing"),
    typed.length === 1 &&
      typed[0]?.severity === 3 &&
      typed[0].range.start.line === 7 &&
      typed[0].message.startsWith("This command takes more than 3 seconds."),
    typed,
  );

  const deep = await produce(pkg.open(DEEP), { output: "run" });
  const [problem] = problemsOf(deep.items);
  expect(
    name("a command that fills the stack"),
    deep.status === "error" &&
      problem?.message ===
        "This command goes deeper than the browser's stack: it cannot be checked here.",
    [deep.status, problem],
  );
  const next = await Promise.all([answers("nought", 20), answers("zero", 25)]);
  expect(
    name("two runs after it"),
    next.every((a) => a.ok),
    next,
  );

  // Files of the page.
  const context = [
    {
      role: "file" as const,
      name: "own.sig",
      text: "sig own.\nkind i type.\ntype a, b i.\ntype e i -> i -> o.\n",
    },
    { role: "file" as const, name: "own.mod", text: "module own.\ne a b.\n" },
  ];
  const uri = pkg.open('Specification "own".\nTheorem edge : {e a b}.\nsearch.\n');
  const [missing] = await pkg.diagnostics(uri);
  expect(
    name("a file that is not there"),
    missing?.severity === 3 && missing.message.startsWith("own.sig is read when an output"),
    missing,
  );
  const again = new Promise<unknown[]>((resolve) => {
    const off = pkg.onNotification("textDocument/publishDiagnostics", (params) => {
      const p = params as { uri: string; diagnostics: unknown[] };
      if (p.uri !== uri) return;
      off();
      resolve(p.diagnostics);
    });
  });
  const there = await produce(uri, { output: "run", context } as Params);
  expect(
    name("a file that is"),
    there.status === "ok" && textOf(there.items) === "Checked. 1 theorem proved.\n",
    there,
  );
  const said = await again;
  expect(name("the editor's side knows it then"), said.length === 0, said);
  const none = await produce(uri, { output: "run", context: [] } as Params);
  const [gone] = problemsOf(none.items);
  expect(
    name("a page that has no such file"),
    gone?.severity === 1 && gone.message === "There is no file own.sig beside the code.",
    gone,
  );
  const faulty = context.map((f) =>
    f.name === "own.mod" ? { ...f, text: "module own.\n\ne a b b.\n" } : f,
  );
  const [within] = problemsOf(
    (await produce(uri, { output: "run", context: faulty } as Params)).items,
  );
  expect(
    name("a fault in a file"),
    within?.range.start.line === 0 && within.message.startsWith("own.mod, line 3: Typing error"),
    within,
  );

  // Hidden lines: a theorem and a query in them are not the reader's.
  const hidden = "Theorem hidden : true.\nsearch.\nQuery true.\n";
  const own = pkg.open(`${hidden}Theorem shown : true.\nsplit.\n`);
  const goals = await produce(own, {
    output: "goals",
    firstLine: 3,
    range: { start: { line: 4, character: 6 }, end: { line: 4, character: 6 } },
  });
  expect(
    name("a line in a text, without the hidden ones"),
    textOf(goals.items).startsWith("Error at line 2: "),
    goals,
  );
  const proved = await produce(pkg.open(`${hidden}Theorem shown : true.\nsearch.\n`), {
    output: "run",
    firstLine: 3,
  });
  expect(
    name("hidden commands print nothing"),
    textOf(proved.items) === "Checked. 1 theorem proved.\n" && proved.items.length === 1,
    proved,
  );

  for (const [text, said] of ENDS) {
    const { status, items } = await produce(pkg.open(text), { output: "run" });
    const last = textOf(items.slice(-1));
    expect(name(`how a run ends: ${text}`), status === "ok" && last === said, [status, last]);
  }

  await pkg.close();
}

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
