/**
 * Runs the Rzk package's outputs and its language server on fixed programs, under Node.js in the
 * world the sandbox frame gives the workers (the conformance kit's host). Run by the `rzk-examples`
 * check:
 *
 *   node languages/rzk/verify.ts <package-dir> <examples-dir>
 *
 * Every `<name>.rzk` of the examples directory is checked twice (a second run shows that runs do not
 * affect each other). A program that checks prints its text, which must equal `<name>.expected`;
 * `error.rzk` must fail at the place given here. The programs after that cover holes, diagrams, a
 * hidden prelude, syntax errors, runs at the same time and after a stop, a full memory, and the
 * editor's requests; and a proof of anything, which Rzk before 0.11.6 took.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { itemsToText, startPackage } from "@paidia/core/conformance";
import type { Goals, Item, Position } from "@paidia/protocol";

const [dir, examples] = process.argv.slice(2);
if (!dir || !examples) throw new Error("usage: verify.ts <package-dir> <examples-dir>");
const example = (name: string) => readFile(join(examples, name), "utf8");

let failed = 0;
function expect(name: string, got: unknown, wanted: unknown) {
  const [g, w] = [JSON.stringify(got), JSON.stringify(wanted)];
  if (isDeepStrictEqual(got, wanted)) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n  got    ${g}\n  wanted ${w}`);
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
      `${start.line + 1}:${start.character + 1}-${end.character + 1} ${["", "error", "warning"][severity]}: ${message.split("\n\n")[0]?.replace(/\s+/g, " ")}`,
  );

/** Its normal form is a tree that fills any memory. */
const ENDLESS = `#lang rzk-1
#data nat := zero | suc (n : nat)
#data tree := leaf | node (l r : tree)
#define full (n : nat) : tree := rec-nat tree leaf (\\ _ t → node t t) n
#define add (m n : nat) : nat := rec-nat nat n (\\ _ r → suc r) m
#define many : nat := add (suc (suc (suc (suc (suc zero))))) (suc (suc (suc zero)))
#compute-nf full (add many (add many (add many (add many many))))
`;

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });
let count = 0;

async function produce(
  output: "run" | "goals" | "diagrams",
  code: string,
  {
    hidden = "",
    at,
    signal,
    onStep = () => {},
  }: {
    hidden?: string;
    at?: Position;
    signal?: AbortSignal;
    onStep?: (step: string) => void;
  } = {},
) {
  const text = hidden + code;
  const uri = pkg.open(text, { uri: `playground:///check/${++count}.rzk` });
  const firstLine = hidden.split("\n").length - 1;
  const { status, items } = await pkg.produce(
    {
      output,
      textDocument: { uri, text, firstLine },
      trigger: output === "run" ? "run" : "demand",
      ...(at ? { range: { start: at, end: at } } : {}),
    },
    { timeoutMs: 300_000, onStep, ...(signal ? { signal } : {}) },
  );
  const of = (kind: string): Item[] => items.filter((i) => i.kind === kind);
  return {
    status,
    text: itemsToText(items),
    found: shown(
      of("application/vnd.playground.diagnostics+json").flatMap((i) => i.data as Diagnostic[]),
    ),
    goals: of("application/vnd.playground.goals+json").flatMap((i) =>
      (i.data as Goals).goals.map((g) => [
        g.name,
        ...g.hypotheses.map((h) => `${h.names} : ${h.type.text}`),
        `⊢ ${g.conclusion.text}`,
      ]),
    ),
    images: of("image/svg+xml").map((i) => i.data as string),
    size: JSON.stringify(items).length,
  };
}

const names = (await readdir(examples)).filter((f) => f.endsWith(".rzk") && f !== "error.rzk");
for (const name of names.sort())
  for (const round of [1, 2]) {
    const { status, text } = await produce("run", await example(name));
    expect(
      `examples/${name} (run ${round})`,
      [status, text],
      ["ok", await example(name.replace(".rzk", ".expected"))],
    );
  }
{
  const { status, found } = await produce("run", await example("error.rzk"));
  expect(
    "examples/error.rzk",
    [status, found],
    ["error", ["5:15-16 error: cannot unify expected type B with actual type A for term x"]],
  );
}

// A family of topes that is false on its whole domain, used outside it: with it every type has a term.
const UNSOUND = `#lang rzk-1
#define empty (A : U) : (t : 2 | ⊥) → A := \\ t → recBOT
#define at (psi : 2 → TOPE) (A : U) (f : (t : 2 | psi t) → A) : (t : 2 | psi t) → A := f
#define anything (A : U) : A
  := let chi := \\ (t : 2 | ⊥) → ⊤ in at chi A (\\ (t : chi) → empty A t) 0₂
`;
{
  const { status, found } = await produce("run", UNSOUND);
  expect(
    "a proof of anything is refused",
    [status, found[0]],
    [
      "error",
      "5:38-40 error: local context is not included in (does not entail) the tope ⊥ in local context (normalised) ⊤ ⊤",
    ],
  );
}

// Holes.
const hole = await example("hole.rzk");
const GOAL = [
  ["?image", "t : 2", "A : U", "B : U", "F : A → B", "x : A", "y : A", "f : hom A x y"],
  ["⊢ B [t ≡ 0₂ ↦ F x, t ≡ 1₂ ↦ F y]"],
].flat();
expect("goals: a hole's goal and context", (await produce("goals", hole)).goals, [GOAL]);
{
  const two = "#lang rzk-1\n#define a (A : U) (x : A) : A := ?one\n#define b : U := ?\n";
  const all = await produce("goals", two);
  expect(
    "goals: every hole",
    all.goals.map((g) => g[0]),
    ["?one", "?"],
  );
  const here = await produce("goals", two, { at: { line: 2, character: 18 } });
  expect("goals: the one at the cursor", here.goals, [["?", "⊢ U"]]);
}
{
  const { goals } = await produce(
    "goals",
    "#lang rzk-1\n#define tri (A : U) (f : ((t , s) : 2 × 2 | s ≤ t) → A) : ((t , s) : 2 × 2 | s ≤ t) → A\n  := \\ (t , s) → ?\n",
  );
  expect("goals: the topes at a hole", goals, [
    ["?", "t : 2", "s : 2", "tope : s ≤ t", "A : U", "f : ((t, s) : 2 × 2 | s ≤ t) → A", "⊢ A"],
  ]);
}
{
  const { status, goals, found } = await produce(
    "goals",
    "#lang rzk-1\n#define a : U := ?\n#define b : U := c\n",
  );
  expect(
    "goals: with an error in the file, both",
    [status, goals, found],
    [
      "error",
      [["?", "⊢ U"]],
      ["3:18-19 error: undefined variable: c", "2:18-19 warning: Hole Goal: U"],
    ],
  );
}

// Diagrams.
const DRAWN = "Δ¹\nΔ²\nhom\nhom2\nid-hom\ncomp-id-witness\n";
{
  const { text, images } = await produce("diagrams", await example("segal.rzk"));
  expect("diagrams: one for each definition over a cube", text, DRAWN);
  const [, , , hom2 = ""] = images;
  expect(
    "diagrams: a triangle, its vertices and its sides",
    [...hom2.matchAll(/<text[^>]*>([^<]*)</g)].map(([, label]) => label),
    ["f", "h", "g", "x", "y", "z"],
  );
  expect(
    "diagrams: each says what it shows",
    images.map((svg) => /<svg [^>]*><title>([^<]*)</.exec(svg)?.[1]),
    [
      "Δ¹",
      "Δ²",
      "hom: points x, y",
      "hom2: points x, y, z; edges f, h, g",
      "id-hom: points x, x; edges x",
      "comp-id-witness: points x, y; edges f",
    ],
  );
  const wrong = await produce("diagrams", await example("error.rzk"));
  expect("diagrams: a file with an error", [wrong.status, wrong.found.length], ["error", 1]);
  const off = `${await example("segal.rzk")}`.replace("\n", '\n#set-option "render" = "none"\n');
  expect(
    "diagrams: turned off by the text",
    (await produce("diagrams", off)).text,
    "No diagrams: the text turns them off with its option `render`.\n",
  );
}

// Lines hidden from the reader.
{
  const hidden = "#lang rzk-1\n#postulate A : U\n#postulate B : U\n";
  const wrong = await produce("run", "#postulate b : B\n#define a : A := b\n", { hidden });
  expect("hidden lines: an error's place is the document's", wrong.found, [
    "5:18-19 error: cannot unify expected type A with actual type B for term b",
  ]);
  const twice = await produce("run", "#postulate A : U\n", { hidden });
  expect(
    "hidden lines: a place in them is named so, one after them counts from the code",
    twice.found,
    [
      "4:1-11 error: duplicate top-level definition A (line 1, column 12) previous top-level definitions found at A (in the hidden lines before the code)",
    ],
  );
  const all = `${await example("segal.rzk")}#define h : U := ?\n#compute-nf (\\ (A : U) → A) U\n`;
  const code =
    "#define k (A : U) (x : A) (t : 2) : A := x\n#define l : U := ?mine\n#compute-nf l\n";
  const { text, found } = await produce("run", code, { hidden: all });
  const { goals } = await produce("goals", code, { hidden: all });
  const diagrams = await produce("diagrams", "#define k : U := U\n", { hidden: all });
  expect(
    "hidden lines: of what they compute, draw or leave open only that there is a hole",
    [text, found, goals, diagrams.images],
    [
      "Computing NF for l\n  ?mine\nChecked, with 2 holes left to fill, 1 of them in the hidden lines.\n33:18 warning: Hole ?mine\n  Goal: U\n",
      ["33:18-23 warning: Hole ?mine Goal: U"],
      [["?mine", "⊢ U"]],
      [],
    ],
  );
  const lemma = "#lang rzk-1\n#define lemma (A : U) : A := ?\n#postulate other (A : U) : A\n";
  const rests = "#define x : Unit := lemma Unit\n";
  expect(
    "hidden lines: a proof that rests on a hole or a postulate there",
    [
      (await produce("run", rests, { hidden: lemma })).text,
      (await produce("goals", rests, { hidden: lemma })).text,
      (await produce("goals", `${rests}#define y : U := ?\n`, { hidden: lemma })).text,
    ],
    [
      "Checked, with 1 hole left in the hidden lines. 1 postulate in the hidden lines is taken without a proof.\n",
      "1 hole in the hidden lines before the code.\n",
      "?\n====\nU\n1 hole in the hidden lines before the code.\n",
    ],
  );
  const document = `# A note on \`#define\`\n\n\`\`\`rzk\n#lang rzk-1\n#compute-nf Unit\n`;
  expect(
    "hidden lines: of a Markdown document",
    (await produce("run", "#compute-nf U\n```\n", { hidden: document })).text,
    "Computing NF for U\n  U\nEverything is ok!\n",
  );
}
{
  const { status, found, size } = await produce(
    "run",
    `#lang rzk-1\n#define a (A : U) (f : A → A) (x : A) : A := ${"f (".repeat(600)}x${")".repeat(600)}\n`,
  );
  expect(
    "a message of megabytes is cut",
    [status, found.length, size < 25_000],
    ["error", 1, true],
  );
}

// Syntax errors, for the editor below too.
const SYNTAX = [
  [
    "#lang rzk-1\n#define a : U := )\n",
    "2:18-19 error: Layout error: found ) without an explicit layout block.",
  ],
  ["#lang rzk-1\n#define a : U\n", "2:13-14 error: syntax error: incomplete command after `U'"],
  ["#define a : U := U\n", "1:1-8 error: syntax error before `#define'"],
  [
    "#lang rzk-1\n#define é : U := (U\n",
    "2:19-20 error: syntax error: incomplete command after `U'",
  ],
  [
    "#lang rzk-1\n#define a : Unit := unit)\n#define b : U := U\n",
    "2:25-26 error: Layout error: found ) without an explicit layout block.",
  ],
] as const;
for (const [code, wanted] of SYNTAX) {
  const { status, found } = await produce("run", code);
  expect(`a syntax error: ${JSON.stringify(code)}`, [status, found], ["error", [wanted]]);
}

// The page takes a hundred steps in a second at most, and says so in its console if there are more.
{
  const steps: string[] = [];
  const start = performance.now();
  await produce("run", `#lang rzk-1\n${"#check U : U\n".repeat(1000)}`, {
    onStep: (step) => steps.push(step),
  });
  expect(
    "steps: some of a thousand short ones",
    [steps[0], steps.length <= (performance.now() - start) / 50 + 1],
    ["Checking U : U", true],
  );
}

// Two playgrounds share this worker: runs at the same time stay apart, and one that is stopped
// leaves nothing to the next.
{
  const two = await Promise.all([
    produce("run", await example("nat.rzk")),
    produce("run", await example("hole.rzk")),
    produce("diagrams", await example("segal.rzk")),
  ]);
  expect(
    "runs at the same time",
    two.map((r) => [r.status, r.text]),
    [
      ["ok", await example("nat.expected")],
      ["ok", await example("hole.expected")],
      ["ok", DRAWN],
    ],
  );
  // How much of a second's work is done: nothing of a stopped run goes on.
  const work = async () => {
    const before = process.cpuUsage();
    await sleep(1000);
    const { user, system } = process.cpuUsage(before);
    return user + system;
  };
  const stop = new AbortController();
  const run = produce("run", ENDLESS, { signal: stop.signal }).catch(
    (error: unknown) => (error as Error).name,
  );
  await sleep(2000);
  const during = await work();
  stop.abort();
  const why = await run;
  const after = await produce("run", await example("nat.rzk"));
  expect(
    "a run after one that was stopped",
    [why, after.status, after.text, (await work()) < during / 2],
    ["AbortError", "ok", await example("nat.expected"), true],
  );
}

// The editor.
const lsp = await startPackage(dir, { roles: ["lsp"], variant: 0 });
const segal = await example("segal.rzk");
const uri = lsp.open(segal);
expect("editor: no error", shown((await lsp.diagnostics(uri)) as Diagnostic[]), []);
const textDocument = { uri };
const use = { line: 27, character: 5 };
const ask = <T>(method: string, params: object = {}) =>
  lsp.request(`textDocument/${method}`, { textDocument, ...params }) as Promise<T>;
expect(
  "editor: hover",
  (await ask<{ contents: { value: string } }>("hover", { position: use })).contents.value
    .replace(/\s+/g, " ")
    .slice(0, 40),
  "```rzk hom2 : (A : U) → (x : A) → (y : A",
);
const DEFINED = { start: { line: 17, character: 8 }, end: { line: 17, character: 12 } };
expect("editor: definition", await ask("definition", { position: use }), { range: DEFINED, uri });
expect(
  "editor: references",
  await ask("references", { position: use, context: { includeDeclaration: true } }),
  [
    { range: DEFINED, uri },
    { range: { start: { line: 27, character: 4 }, end: { line: 27, character: 8 } }, uri },
  ],
);
expect(
  "editor: it is formatted as Rzk formats",
  (
    await ask<{ newText: string }[]>("formatting", { options: { tabSize: 2, insertSpaces: true } })
  ).map((e) => e.newText),
  [segal],
);
// Another document has a scope of its own.
const other = lsp.open("#lang rzk-1\n#define hom2 : U := hom\n");
expect(
  "editor: two documents share no name",
  shown((await lsp.diagnostics(other)) as Diagnostic[]),
  ["2:21-24 error: undefined variable: hom"],
);
for (const [code, wanted] of SYNTAX)
  expect(
    `editor: ${JSON.stringify(code)}`,
    shown((await lsp.diagnostics(lsp.open(code))) as Diagnostic[]),
    [wanted],
  );
// While the text does not parse, the names known before are still offered.
lsp.open(`${segal}#define next : U := `, { uri });
expect("editor: a syntax error", shown((await lsp.diagnostics(uri)) as Diagnostic[]), [
  "30:18-20 error: syntax error: incomplete command after `:='",
]);
{
  const offered = (
    await ask<{ label: string; detail?: string }[]>("completion", {
      position: { line: 28, character: 20 },
    })
  ).filter(({ label }) => ["id-hom", "next", "#define"].includes(label));
  expect(
    "editor: completion",
    offered.map(({ label, detail }) => `${label} ${detail}`),
    ["id-hom (A : U) → (x : A) → hom A x x", "next undefined", "#define a definition"],
  );
}

// A full memory: Rzk's limit is 512 MB in each of the two, and neither calls the text checked. The
// editor computes nothing, so its text is a term of two million parts.
{
  const FULL = "error: Rzk stopped: it needs more memory than it may use.";
  const long = lsp.open(`#lang rzk-1\n#define a : U := ${"(U) ".repeat(2_000_000)}\n`);
  const [{ status, found }, marks] = await Promise.all([
    produce("run", ENDLESS),
    lsp.diagnostics(long, { timeoutMs: 300_000 }) as Promise<Diagnostic[]>,
  ]);
  expect(
    "a full memory, in a run and in the editor",
    [status, found, shown(marks), process.resourceUsage().maxRSS < 3 * 2 ** 20],
    ["error", [`1:1-12 ${FULL}`], [`1:1-1 ${FULL}`], true],
  );
}
await lsp.close();
await pkg.close();

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
