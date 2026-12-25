/**
 * Runs the Agda package's outputs on fixed programs, under Node.js in the
 * world the sandbox frame gives the worker (the conformance kit's host). Run
 * by the `agda-examples` check:
 *
 *   node languages/agda/verify.ts <package-dir> <examples-dir> [--without-library]
 *
 * Every `<name>.agda` of the examples directory is checked twice (a second run
 * shows that runs do not affect each other). A program that checks prints its
 * text, which must equal `<name>.expected`. A name ending in `error` must fail
 * instead: its `.expected` lists the diagnostics, one per line, as
 * `line:column severity: message`, the message on one line. (The conformance kit
 * takes only examples that run, so these are checked here.) The fixed
 * programs after that cover `goals` and a name's detail in them
 * (`playground/inspect`), `normalise`, a syntax error, an unsolved meta
 * variable, a program whose module is named by a path, and a warning a program
 * turns on (Agda 2.9.0's unused imports); then the language server: how soon a second
 * hover answers, the names in scope that it completes, and that what it asks for them
 * delays no diagnostics (a text that does not load, one with a type that computes to
 * ten thousand constructors, one with hundreds of variables). With
 * `--without-library` the package is one built with `libraries = [ ]`: a
 * program that imports the standard library fails there, and the manifest's
 * description does not name the library.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { itemsToText, startPackage } from "@paidia/core/conformance";
import type { Goals, Item, Range } from "@paidia/protocol";

const [dir, examples, flag] = process.argv.slice(2);
if (!dir || !examples || (flag !== undefined && flag !== "--without-library"))
  throw new Error("usage: verify.ts <package-dir> <examples-dir> [--without-library]");
const withoutLibrary = flag !== undefined;

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

interface Run {
  status: string;
  text: string;
  diagnostics: string[];
  items: Item[];
  uri: string;
}

let count = 0;
async function produce(
  output: string,
  code: string,
  trigger: "run" | "demand" = "run",
  range?: Range,
): Promise<Run> {
  const uri = pkg.open(code, { uri: `playground:///check/p${++count}.agda` });
  const { status, items } = await pkg.produce(
    { output, textDocument: { uri }, trigger, ...(range ? { range } : {}) },
    { timeoutMs: 300_000 },
  );
  const diagnostics = items
    .filter((i) => i.kind === "application/vnd.playground.diagnostics+json")
    .flatMap(
      (i) =>
        i.data as {
          range: { start: { line: number; character: number } };
          severity: number;
          message: string;
        }[],
    )
    .map(
      (d) =>
        `${d.range.start.line + 1}:${d.range.start.character + 1} ${["", "error", "warning", "info"][d.severity]}: ${d.message.replace(/\s+/g, " ")}`,
    );
  return { status, text: itemsToText(items), diagnostics, items, uri };
}

let failed = 0;
function expect(name: string, condition: boolean, detail: () => string) {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${detail()}`);
  }
}

/** The range of `needle`'s first occurrence in `code`. */
function select(code: string, needle: string): Range {
  const at = code.indexOf(needle);
  if (at < 0) throw new Error(`no ${needle} in the program`);
  const position = (offset: number) => {
    const before = code.slice(0, offset).split("\n");
    return { line: before.length - 1, character: (before.at(-1) ?? "").length };
  };
  return { start: position(at), end: position(at + needle.length) };
}

const names = (await readdir(examples))
  .filter((f) => f.endsWith(".agda"))
  .map((f) => f.slice(0, -5));
for (const name of names.sort()) {
  const code = await readFile(join(examples, `${name}.agda`), "utf8");
  const fails = name.endsWith("error");
  const expected = await readFile(join(examples, `${name}.expected`), "utf8").catch(() => "");
  for (const round of [1, 2]) {
    const got = await produce("run", code);
    // Goals are diagnostics too: only the text of a program that checks is compared.
    const shown = fails ? `${got.diagnostics.join("\n")}\n` : got.text;
    expect(
      `examples/${name} (run ${round})`,
      shown === expected && got.status === (fails ? "error" : "ok"),
      () =>
        `status ${got.status}, got ${JSON.stringify(shown)}, expected ${JSON.stringify(expected)}`,
    );
  }
}

{
  const code = await readFile(join(examples, "hole.agda"), "utf8");
  const hole = select(code, "?\n");
  const here = await produce("goals", code, "demand", { start: hole.start, end: hole.start });
  const goal = here.items.find((i) => i.kind === "application/vnd.playground.goals+json");
  const [shown] = (goal?.data as Goals | undefined)?.goals ?? [];
  expect(
    "goals: the goal under the cursor, with its context",
    here.status === "ok" &&
      here.text.startsWith("?0 at line 16") &&
      shown?.conclusion.text === "suc (n + zero) ≡ suc n" &&
      shown.hypotheses.map((h) => `${h.names.join(", ")} : ${h.type.text}`).join() === "n : ℕ",
    () => JSON.stringify(here),
  );
  // Each name is a tag; a tag's detail is the name's type and where the module binds it.
  const conclusion = shown?.conclusion;
  const suc = conclusion?.tags?.find((t) => t.from === 0);
  const detail = (await pkg.request("playground/inspect", {
    output: "goals",
    textDocument: { uri: here.uri },
    item: goal?.id,
    tag: suc?.id,
  })) as { contents: string; definition?: Range } | null;
  expect(
    "goals: a name's detail, and where the module binds it",
    detail?.contents.includes("suc : ℕ → ℕ") === true && detail.definition?.start.line === 6,
    () => JSON.stringify({ goal, detail }),
  );
  const elsewhere = await produce("goals", code, "demand", {
    start: { line: 0, character: 0 },
    end: { line: 0, character: 0 },
  });
  expect(
    "goals: away from any goal, all of them",
    elsewhere.status === "ok" && elsewhere.text.startsWith("?0 at line 16"),
    () => JSON.stringify(elsewhere),
  );
}
{
  const code = await readFile(join(examples, "nat.agda"), "utf8");
  const expression = "suc (suc zero) + suc zero";
  const got = await produce("normalise", `${code}\n-- ${expression}\n`, "demand", undefined);
  expect(
    "normalise: with no selection, says so",
    got.status === "ok" && /Select/.test(got.text),
    () => JSON.stringify(got),
  );
  const text = `${code}\n-- ${expression}\n`;
  const normal = await produce("normalise", text, "demand", select(text, expression));
  expect(
    "normalise: the selected expression",
    normal.status === "ok" && normal.text === "suc (suc (suc zero))\n",
    () => JSON.stringify(normal),
  );
  const bad = await produce("normalise", text, "demand", select(text, "suc (suc zero)"));
  expect(
    "normalise: a name that is in scope, a type that is not an error",
    bad.status === "ok",
    () => JSON.stringify(bad),
  );
}
{
  const got = await produce("run", "module Syntax where\ndata : Set where\n");
  expect("a syntax error", got.status === "error" && got.diagnostics.length > 0, () =>
    JSON.stringify(got),
  );
}
{
  const got = await produce(
    "run",
    "module Meta where\nopen import Agda.Builtin.Nat\nx : Nat\nx = _\n",
  );
  expect(
    "an unsolved meta variable",
    got.status === "error" && got.diagnostics.some((d) => d.startsWith("4:5 error")),
    () => JSON.stringify(got),
  );
}
{
  const got = await produce(
    "run",
    "module Deep.Path.Name where\nopen import Agda.Builtin.Unit\nu : ⊤\nu = tt\n",
  );
  expect("a module with a dotted name", got.status === "ok", () => JSON.stringify(got));
}

{
  // A warning Agda 2.9.0 added, turned on by the program: an import nothing uses.
  const got = await produce(
    "run",
    "{-# OPTIONS -WUnusedImports #-}\nmodule Unused where\nopen import Agda.Builtin.Nat\nopen import Agda.Builtin.Bool\nx : Bool\nx = true\n",
  );
  expect(
    "a warning the program turns on: an unused import",
    got.status === "ok" &&
      got.diagnostics.join() === "3:1 warning: Redundant opening of Agda.Builtin.Nat",
    () => JSON.stringify(got),
  );
}
{
  const got = await produce("run", "module Library where\nopen import Data.Nat using (ℕ)\n");
  expect(
    withoutLibrary
      ? "without the library: importing it is an error"
      : "with the library: a module of it imports",
    withoutLibrary
      ? got.status === "error" && got.diagnostics.some((d) => d.includes("Data.Nat"))
      : got.status === "ok",
    () => JSON.stringify(got),
  );
}

// The language server answers from its last check of the text: a hover loads nothing again.
if (!withoutLibrary) {
  const lsp = await startPackage(dir, { roles: ["lsp"], variant: 0 });
  const code = await readFile(join(examples, "stdlib.agda"), "utf8");
  const uri = lsp.open(code, { uri: "playground:///check/lsp.agda" });
  const hover = (needle: string) =>
    lsp.request("textDocument/hover", {
      textDocument: { uri },
      position: select(code, needle).start,
    });
  const labels = async (text: string, position: Range["start"]) => {
    lsp.open(text, { uri });
    const answer = (await lsp.request("textDocument/completion", {
      textDocument: { uri },
      position,
    })) as { items: { label: string }[] } | { label: string }[] | null;
    return (Array.isArray(answer) ? answer : (answer?.items ?? [])).map(({ label }) => label);
  };
  await lsp.diagnostics(uri, { timeoutMs: 120_000 });
  const started = performance.now();
  const shown = JSON.stringify(await hover("ℕ"));
  const took = performance.now() - started;
  expect("a hover after the check, in under 0.3 s", shown.includes("ℕ : Set") && took < 300, () =>
    JSON.stringify({ shown, took }),
  );
  // While a line is being written, which does not load.
  const text = `${code}\n`;
  const line = text.split("\n").length - 1;
  const names = await labels(`${text}x = `, { line, character: 4 });
  const module = await labels(`${text}x = Data.Nat.`, { line, character: 13 });
  expect(
    "completion: the names in scope at the last load that worked, and after a module's name its own",
    names.includes("_+_") &&
      names.includes("swap") &&
      !names.includes("suc") &&
      module.includes("suc") &&
      !module.includes("swap"),
    () => JSON.stringify({ names, module }),
  );

  // The diagnostics wait for no question: against the example alone, on the same machine.
  let texts = 0;
  const check = async (text: string) => {
    const uri = lsp.open(text, { uri: `playground:///check/lsp${++texts}.agda` });
    const started = performance.now();
    const diagnostics = await lsp.diagnostics(uri, { timeoutMs: 120_000 });
    return { uri, diagnostics, took: performance.now() - started };
  };
  const alone = (await check(code)).took;
  const soon = (name: string, took: number, right: boolean, got: unknown) =>
    expect(`diagnostics as soon as the example's: ${name}`, right && took < 2 * alone, () =>
      JSON.stringify({ took, alone, got }),
    );
  const mistake = await check(`${code}\nbad = nosuch\n`);
  soon(
    "a name that is not in scope",
    mistake.took,
    mistake.diagnostics.length === 1 && /nosuch/.test(JSON.stringify(mistake.diagnostics)),
    mistake.diagnostics,
  );
  const lemmas = Array.from(
    { length: 150 },
    (_, i) =>
      `lem${i} : (a${i} b${i} : ℕ) → a${i} + b${i} ≡ a${i} + b${i}\nlem${i} a${i} b${i} = refl`,
  );
  const long = await check(
    `${code.replace("using (_≡_)", "using (_≡_; refl)")}\n${lemmas.join("\n")}\n`,
  );
  soon("three hundred variables", long.took, long.diagnostics.length === 0, long.diagnostics);
  const numbers = `module Numbers where
data N : Set where
  z : N
  s : N → N
_+_ : N → N → N
z + b = b
s a + b = s (a + b)
_*_ : N → N → N
z * b = z
s a * b = b + (a * b)
data _≡_ {A : Set} (x : A) : A → Set where
  refl : x ≡ x
ten = s (s z) * s (s (s (s (s z))))
large = (ten * ten) * (ten * ten)
proof : large ≡ large
proof = refl
hole : large ≡ large
hole = ?
`;
  const large = await check(numbers);
  const type = async (needle: string) =>
    JSON.stringify(
      await lsp.request("textDocument/hover", {
        textDocument: { uri: large.uri },
        position: select(numbers, needle).start,
      }),
    );
  const [proof, goal] = [await type("proof ="), await type("?")];
  soon(
    "a type that computes to ten thousand constructors, which hover shows as it is written",
    large.took,
    large.diagnostics.length === 1 &&
      proof.includes("proof : large ≡ large") &&
      goal.includes("?0 : large ≡ large"),
    { diagnostics: large.diagnostics, proof, goal },
  );
  await lsp.close();
}

{
  const { description } = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as {
    description: string;
  };
  expect(
    withoutLibrary
      ? "without the library: the description does not name it"
      : "with the library: the description names it",
    description.includes("standard library") !== withoutLibrary,
    () => description,
  );
}

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
