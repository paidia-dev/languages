/**
 * Runs the Twelf package's outputs and its language worker on fixed signatures, under Node.js in
 * the world the sandbox frame gives the workers (the conformance kit's host). Run by the
 * `twelf-examples` check:
 *
 *   node languages/twelf/verify.ts <package-dir> <examples-dir>
 *
 * Every `<name>.elf` of the examples directory is checked twice (a second run shows that runs do not
 * affect each other). Its text must equal `<name>.expected`; `missing.elf` must fail at the place
 * given here. The signatures after that cover the other two outputs, places in text beyond ASCII,
 * a hidden prelude, what the package refuses, searches stopped half way, and the editor's requests.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { printedText, startPackage } from "@paidia/core/conformance";
import type { Position } from "@paidia/protocol";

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
      `${start.line + 1}:${start.character + 1}-${end.character + 1} ${["", "error", "warning", "note"][severity]}: ${message.replace(/\s+/g, " ")}`,
  );

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });
let count = 0;

async function produce(
  output: "run" | "answers" | "theorems",
  code: string,
  { hidden = "", signal }: { hidden?: string; signal?: AbortSignal } = {},
) {
  const uri = pkg.open(hidden + code, { uri: `playground:///check/${++count}.elf` });
  const firstLine = hidden.split("\n").length - 1;
  const { status, items } = await pkg.produce(
    {
      output,
      textDocument: { uri },
      trigger: output === "run" ? "run" : "demand",
      ...(firstLine > 0 ? { firstLine } : {}),
    },
    { timeoutMs: 300_000, ...(signal ? { signal } : {}) },
  );
  return {
    status,
    text: printedText(items),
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
    "answers: a signature with no query",
    (await produce("answers", NAT)).text,
    "No queries. Write one such as `%query 1 * plus X Y (s z).`\n",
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
expect(
  "an exception of Twelf's own, as native Twelf has it",
  (await produce("run", `%sig NAT = {\n${NAT}}.\nb : type.\n%struct B : NAT %where {nat := b.}.\n`))
    .found,
  ["1:1-1 error: Twelf stopped: it raised the exception Match, an error of its own."],
);

// What the package has not: Twelf's unsafe declarations, off as in Twelf itself.
expect(
  "%trustme and %assert are refused",
  [
    (await produce("run", `${EVEN}%trustme %total N (even N).\n`)).found,
    (await produce("run", `${EVEN}%assert (even _).\n`)).found,
  ],
  [
    ["7:1-9 error: Twelf takes %trustme only with its flag `unsafe`, which is off here."],
    ["7:1-8 error: Twelf takes %assert only with its flag `unsafe`, which is off here."],
  ],
);
expect("a syntax error", (await produce("run", "nat : (type.\n")).found, [
  "1:7-13 error: Unmatched open parenthesis",
]);

// Two playgrounds share this worker: runs at the same time stay apart, and an endless search that
// is stopped leaves nothing to the next.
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
  const why = await produce("run", "a : type.\nl : a <- a.\n%query 1 1 a.\n", {
    signal: AbortSignal.timeout(500),
  }).catch((error: unknown) => (error as Error).name);
  const after = await produce("run", await example("search.elf"));
  expect(
    "a run after an endless search that was stopped",
    [why, after.status, after.text],
    ["AbortError", "ok", await example("search.expected")],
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
