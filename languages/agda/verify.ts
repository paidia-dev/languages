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
 * variable, a program whose module is named by a path, a warning a program
 * turns on (Agda 2.9.0's unused imports), and, where Node.js can suspend Agda
 * (./staying.ts), a run that is stopped. The language server has a check of its
 * own (./lsp.check.ts). With `--without-library` the package is one built with `libraries = [ ]`: a
 * program that imports the standard library fails there, and the manifest's
 * description does not name the library.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { itemsToText, startPackage } from "@paidia/core/conformance";
import type { Goals, Item, Range } from "@paidia/protocol";
import { expecting, select } from "./expect.ts";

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

const { expect, finish } = expecting();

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
      // Once: not as a problem too.
      here.diagnostics.length === 0 &&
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
  const code = await readFile(join(examples, "mirror.agda"), "utf8");
  const expression = "mirror small";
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
    normal.status === "ok" && normal.text === "node (node leaf 3 leaf) 2 (node leaf 1 leaf)\n",
    () => JSON.stringify(normal),
  );
  const bad = await produce("normalise", text, "demand", select(text, "small"));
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

if ("Suspending" in WebAssembly) {
  // An Agda that can be suspended hears that the reader pressed Stop, and stays for the next run.
  const uri = pkg.open(
    "module Loop where\nopen import Agda.Builtin.Nat\nopen import Agda.Builtin.Equality\n{-# TERMINATING #-}\nf : Nat → Nat\nf n = f n\np : f 0 ≡ 0\np = refl\n",
  );
  const stopped = await pkg
    .produce(
      { output: "run", textDocument: { uri }, trigger: "run" },
      { signal: AbortSignal.timeout(2000) },
    )
    .then(() => "it ended", String);
  const next = await produce("run", "module Next where\nx : Set₁\nx = Set\n");
  expect(
    "a run without an end is stopped, and its worker stays",
    /TimeoutError/.test(stopped) && next.status === "ok" && pkg.restarts === 0,
    () => JSON.stringify({ stopped, next, restarts: pkg.restarts }),
  );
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
finish();
