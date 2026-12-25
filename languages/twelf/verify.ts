/**
 * Runs the Twelf package's outputs and its language worker on fixed signatures, under Node.js in
 * the world the sandbox frame gives the workers (the conformance kit's host). Run by the
 * `twelf-examples` check:
 *
 *   node languages/twelf/verify.ts <package-dir> <examples-dir>
 *
 * Every `<name>.elf` of the examples directory is checked twice (a second run shows that runs do not
 * affect each other). Its text must equal `<name>.expected`; `missing.elf` must fail at the place
 * given here. The signatures after that cover the other two outputs, errors that Twelf gives no
 * place, places in text beyond ASCII, a hidden prelude, what the package refuses, searches stopped
 * half way, a full memory, and the editor's requests.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { itemsToText, startPackage } from "@paidia/core/conformance";
import type { Item, Position } from "@paidia/protocol";
import { lateLines } from "../late-lines.check.ts";

const [dir, examples] = process.argv.slice(2);
if (!dir || !examples) throw new Error("usage: verify.ts <package-dir> <examples-dir>");
const example = (name: string) => readFile(join(examples, name), "utf8");

let failed = 0;
function expect(name: string, got: unknown, wanted: unknown) {
  if (isDeepStrictEqual(got, wanted)) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(
      `FAIL ${name}\n  got    ${JSON.stringify(got)}\n  wanted ${JSON.stringify(wanted)}`,
    );
  }
}

interface Diagnostic {
  range: { start: Position; end: Position };
  severity: number;
  message: string;
}
const shown = (diagnostics: Diagnostic[]) =>
  diagnostics.map(
    ({ range: { start, end }, severity, message }) =>
      `${start.line + 1}:${start.character + 1}-${end.line > start.line ? `${end.line + 1}:` : ""}${end.character + 1} ${["", "error", "warning", "note"][severity]}: ${message.replace(/\s+/g, " ")}`,
  );

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });
let count = 0;

async function produce(
  output: "run" | "answers" | "theorems",
  code: string,
  {
    hidden = "",
    ...options
  }: {
    hidden?: string;
    signal?: AbortSignal;
    onStep?: (step: string) => void;
    onItems?: (items: Item[]) => void;
  } = {},
) {
  const text = hidden + code;
  const uri = pkg.open(text, { uri: `playground:///check/${++count}.elf` });
  const firstLine = hidden.split("\n").length - 1;
  const { status, items } = await pkg.produce(
    {
      output,
      textDocument: { uri, text, firstLine },
      trigger: output === "run" ? "run" : "demand",
    },
    { timeoutMs: 300_000, ...options },
  );
  return {
    status,
    text: itemsToText(
      items.filter((i) => i.kind !== "application/vnd.playground.diagnostics+json"),
    ),
    found: shown(
      items
        .filter((i) => i.kind === "application/vnd.playground.diagnostics+json")
        .flatMap((i) => i.data as Diagnostic[]),
    ),
  };
}

const names = (await readdir(examples)).filter((f) => f.endsWith(".elf") && f !== "missing.elf");
for (const name of names.sort())
  for (const round of [1, 2]) {
    const { status, text } = await produce("run", await example(name));
    expect(
      `examples/${name} (run ${round})`,
      [status, text],
      ["ok", await example(name.replace(".elf", ".expected"))],
    );
  }
{
  const { status, found } = await produce("run", await example("missing.elf"));
  expect(
    "examples/missing.elf",
    [status, found],
    ["error", ["12:8-9 error: Coverage error --- missing cases: {X1:nat} |- half (s z) X1."]],
  );
}

// The other two outputs.
const NAT = "nat : type.\nz : nat.\ns : nat -> nat.\n";
const EVEN = `${NAT}even : nat -> type.\nez : even z.\nes : even (s (s N)) <- even N.\n`;
{
  const { text } = await produce(
    "answers",
    `${EVEN}%mode even +N.\n%query 1 * even (s (s z)).\n%solve two : even (s (s z)).\n%terminates N (even N).\n`,
  );
  expect(
    "answers: those of the queries, and nothing else",
    text,
    "%query 1 *\n\neven (s (s z)).\n---------- Solution 1 ----------\nEmpty Substitution.\n____________________________________________\n\n%solve \neven (s (s z)).\n OK\ntwo : even (s (s z)) = es ez.\n",
  );
  const theorems = await produce(
    "theorems",
    `${EVEN}%mode even +N.\n%query 1 * even (s (s z)).\n%worlds () (even _).\n%terminates N (even N).\n`,
  );
  expect(
    "theorems: what was proved, and nothing else",
    theorems.text,
    "%mode +{N:nat} (even N).\n%worlds () (even _).\n%terminates N (even N).\n",
  );
  expect(
    "answers: of the other two searches",
    (
      await produce(
        "answers",
        `${EVEN}%worlds () (even _).\n%tabled even.\n%querytabled 1 1 even z.\n%fquery even z.\n`,
      )
    ).text
      .split("\n")
      .filter((line) => line.startsWith("%")),
    ["%querytabled 1 1", "%fquery even z."],
  );
  expect(
    "theorems: of the other checks",
    (
      await produce(
        "theorems",
        `${NAT}pred : nat -> nat -> type.\n%mode pred +M -N.\np : pred (s N) N.\npz : pred z z.\n%worlds () (pred _ _).\n%unique pred +M -1N.\n%covers pred +M -N.\n%terminates M (pred M _).\n%reduces N <= M (pred M N).\n`,
      )
    ).text
      .split("\n")
      .map((line) => line.split(" ", 1)[0]),
    ["%mode", "%worlds", "%unique", "%covers", "%terminates", "%reduces", ""],
  );
  expect(
    "answers: a signature with no query",
    (await produce("answers", NAT)).text,
    "No queries. Write one such as `%query 1 * plus X Y (s z).`\n",
  );
}

// Twelf hands this error over with no place, and with nothing that says it is one.
const TOTAL = `${EVEN}%mode even +N.\n%total N\n  (even N).\n`;
const NO_WORLDS = "8:1-9:12 error: Family even has no worlds declaration";
for (const output of ["run", "answers", "theorems"] as const) {
  const { status, text, found } = await produce(output, TOTAL);
  expect(
    `${output}: an error without a place`,
    [status, text.includes("worlds"), found],
    ["error", false, [NO_WORLDS]],
  );
}
{
  const { status, text, found } = await produce("run", "one = s z.\n", { hidden: TOTAL });
  expect(
    "hidden lines: an error without a place ends the check",
    [status, text, found],
    ["error", "", [NO_WORLDS]],
  );
}
{
  const steps: string[] = [];
  await produce("run", `${EVEN}%query 1 * even z.\n`, { onStep: (step) => steps.push(step) });
  expect(
    "steps: what follows a declaration, and a query before it searches",
    [steps[0], steps.includes("even z.")],
    ["what follows `nat : type.`", true],
  );
}

// Places: Twelf counts bytes, the page UTF-16.
expect(
  "a place after letters beyond ASCII",
  (await produce("run", "ν : type.\n𝔸 : ν. β : δ.\n")).found.slice(0, 1),
  ["2:13-14 error: Undeclared identifier δ"],
);

// Lines hidden from the reader.
expect(
  "hidden lines: an error's place is the document's",
  (await produce("run", "one : nat = s q.\n", { hidden: NAT })).found.slice(0, 1),
  ["4:15-16 error: Undeclared identifier q"],
);
{
  const { status, found } = await produce("run", "one = s z.\n", { hidden: `${NAT}two : nt.\n` });
  expect(
    "hidden lines: an error with a place",
    [status, found[0]],
    ["error", "4:7-9 error: Undeclared identifier nt"],
  );
}
expect(
  "hidden lines: nothing of what they declare or ask",
  (await produce("run", "one = s z.\n", { hidden: `${EVEN}%query 1 * even z.\n` })).text,
  "one : nat = s z.\n",
);
expect(
  "hidden lines: an error that the code finds in them",
  (
    await produce("run", "%mode even -N.\n", {
      hidden: `${NAT}even : nat -> type.\nany : even N.\n`,
    })
  ).found,
  [
    "5:12-13 error: Constant any Occurrence of variable N in output (-) argument not necessarily ground",
  ],
);

// Modules.
expect(
  "a signature with a name, and a structure of it",
  (await produce("run", `%sig NAT = {\n${NAT}}.\n%struct N : NAT.\none : N.nat = N.s N.z.\n`)).text,
  "nat : type.\nz : nat.\ns : nat -> nat.\n%sig NAT = { ... }.\n%struct N : { ... }.\none : N.nat = N.s N.z.\n",
);
const MATCH = `%sig NAT = {\n${NAT}}.\nb : type.\n%struct B : NAT %where {nat := b.}.\nc : b.\n`;
const STOPPED = "7:1-36 error: Twelf stopped: it raised the exception Match, an error of its own.";
{
  const { status, found } = await produce("run", MATCH);
  expect(
    "an exception of Twelf's own, as native Twelf has it",
    [status, found],
    ["error", [STOPPED]],
  );
}

// What the package has not: Twelf's unsafe declarations, off as in Twelf itself.
expect(
  "%trustme and %assert are refused",
  [
    (await produce("run", `${EVEN}%trustme %total N (even N).\n`)).found,
    (await produce("run", `${EVEN}%assert (even _).\n`)).found,
  ],
  [
    ["7:1-28 error: Twelf takes %trustme only with its flag `unsafe`, which is off here."],
    ["7:1-18 error: Twelf takes %assert only with its flag `unsafe`, which is off here."],
  ],
);
expect("a syntax error", (await produce("run", "nat : (type.\n")).found, [
  "1:7-13 error: Unmatched open parenthesis",
]);

// Two playgrounds share this worker: runs at the same time stay apart, an endless search holds up no
// other run, and nothing of it goes on when it is stopped.
{
  const two = await Promise.all([
    produce("run", await example("search.elf")),
    produce("run", await example("plus.elf")),
  ]);
  expect(
    "runs at the same time",
    two.map((r) => [r.status, r.text]),
    [
      ["ok", await example("search.expected")],
      ["ok", await example("plus.expected")],
    ],
  );
  // How much of a second's work is done.
  const work = async () => {
    const before = process.cpuUsage();
    await sleep(1000);
    const { user, system } = process.cpuUsage(before);
    return user + system;
  };
  const stop = new AbortController();
  let searches = () => {};
  const searching = new Promise<void>((resolve) => {
    searches = resolve;
  });
  // Two ways at each of 40 steps, none to an end, and an answer before them, which is shown.
  const steps = `${"(s ".repeat(40)}z${")".repeat(40)}`;
  const run = produce(
    "run",
    `${NAT}p : nat -> type.\npl : p (s N) <- p N.\npr : p (s N) <- p N.\na : type.\na1 : a.\na2 : a <- p ${steps}.\n%query 2 * a.\n`,
    {
      signal: stop.signal,
      onItems: (items) => itemsToText(items).includes("Solution 1") && searches(),
    },
  ).then(
    ({ status }) => status,
    (error: unknown) => (error as Error).name,
  );
  await searching;
  const beside = await produce("run", await example("search.elf"));
  const during = await work();
  stop.abort();
  const why = await run;
  const after = (await work()) < during / 2;
  expect(
    "a run beside an endless search, which is then stopped",
    [beside.status, beside.text, why, after],
    ["ok", await example("search.expected"), "AbortError", true],
  );
}
{
  // A query with two ways at each step and an answer at none: 18 steps take a while, 60 for ever.
  const search = (steps: number) => `%query 0 * p ${"(s ".repeat(steps)}z${")".repeat(steps)}.`;
  const many = Array.from({ length: 10_600 }, (_, i) => `a${i} : type.`);
  const code = [
    `${NAT}p : nat -> type.\npl : p (s N) <- p N.\npr : p (s N) <- p N.`,
    ...many,
    search(18),
    "step : type.\nloss : type.",
    search(60),
  ];
  expect(
    "one that said much and then searches shows each declaration as it is checked",
    (await lateLines(pkg, code.join("\n"), 0, "loss : type.")).split("  ").at(-1),
    "step : type. loss : type.",
  );
}
{
  const { status, found } = await produce("run", "a : type.\nl : a <- a.\n%solve x : a.\n");
  expect(
    "a full memory",
    [status, found],
    ["error", ["3:1-14 error: Twelf stopped: it needs more memory than it may use."]],
  );
}

// The editor.
const lsp = await startPackage(dir, { roles: ["lsp"], variant: 0 });
const search = await example("search.elf");
const uri = lsp.open(search);
expect("editor: no error, and no search", shown((await lsp.diagnostics(uri)) as Diagnostic[]), []);
const ask = <T>(uri: string, method: string, position: Position) =>
  lsp.request(`textDocument/${method}`, { textDocument: { uri }, position }) as Promise<T>;
const lines = search.split("\n");
const at = (needle: string): Position => {
  const line = lines.findIndex((l) => l.includes(needle));
  return { line, character: (lines[line] ?? "").indexOf(needle) };
};
const use = at("plus M N three");
expect("editor: hover", await ask(uri, "hover", use), {
  contents: { kind: "markdown", value: "```twelf\nplus : nat -> nat -> nat -> type.\n```" },
});
{
  const start = at("plus : ");
  expect("editor: definition", await ask(uri, "definition", use), {
    uri,
    range: { start, end: { line: start.line, character: start.character + 4 } },
  });
}
// A search without end is not run while one types, and what a %solve defines is not an error.
const endless = lsp.open(
  "a : type.\nl : a <- a.\nb : a -> type.\n%query 1 1 a.\n%solve x : a.\ny : b x.\n",
);
expect("editor: a search is left to Run", shown((await lsp.diagnostics(endless)) as Diagnostic[]), [
  "6:7-8 note: `x` comes from a `%solve`, which searches only when you run the signature. From here on only a run checks it.",
]);
{
  // Neither what follows from that, nor a name in a signature of its own.
  const marks = async (code: string) =>
    shown((await lsp.diagnostics(lsp.open(code))) as Diagnostic[]).map(
      (d) => d.split(", which", 1)[0],
    );
  expect(
    "editor: a definition by a %solve's constant",
    [
      await marks(`${NAT}%solve four : nat.\nx = four.\n`),
      await marks(`%sig A = {\n${NAT}%solve q : nat.\n}.\n%struct a : A.\ny : a.nat = a.q.\n`),
    ],
    [["5:5-9 note: `four` comes from a `%solve`"], ["8:13-16 note: `a.q` comes from a `%solve`"]],
  );
  expect(
    "editor: an error without a place, and Twelf stopped",
    [await marks(TOTAL), await marks(MATCH)],
    [[NO_WORLDS], [STOPPED]],
  );
}
// Another document has a signature of its own.
const other = lsp.open("two : nat.\n");
expect(
  "editor: two documents share no name",
  shown((await lsp.diagnostics(other)) as Diagnostic[])[0],
  "1:7-10 error: Undeclared identifier nat",
);
// While the text has an error, the names known before are still offered.
lsp.open(search.replace("nat : type.", "nat : typ."), { uri });
expect(
  "editor: an error",
  shown((await lsp.diagnostics(uri)) as Diagnostic[])[0],
  "1:7-10 error: Undeclared identifier typ",
);
{
  const offered = (
    await ask<{ label: string; detail?: string }[]>(uri, "completion", at("plus M N three"))
  ).filter(({ label }) => ["plus-s", "%total"].includes(label));
  expect(
    "editor: completion",
    offered.map(({ label, detail }) => `${label}: ${detail}`),
    [
      "plus-s: plus-s : {M:nat} {N:nat} {K:nat} plus M N K -> plus (s M) N (s K).",
      "%total: checks that a relation is a total function: a proof of a theorem",
    ],
  );
}
await lsp.close();
await pkg.close();

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
