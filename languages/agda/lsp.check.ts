/**
 * Runs the Agda package's language server on fixed programs, under Node.js in the world the sandbox
 * frame gives the worker (the conformance kit's host). The `agda-lsp` check runs it twice: with JSPI
 * (`WebAssembly.Suspending`) one Agda stays between the checks (./staying.ts), without it each check
 * has an Agda of its own.
 *
 *   node languages/agda/lsp.check.ts <package-dir>
 *
 * Both: how soon a second hover answers, the names in scope that it completes, what it says of each
 * name in a text (colours, definitions, references), and that what it asks
 * for them delays no diagnostics (a text that does not load, one with a type that computes to ten
 * thousand constructors, one with hundreds of variables). The one that stays: each text of a series
 * gets the diagnostics of a fresh Agda, the first text of a worker of its own, and a text whose check
 * has no end holds up neither its newer text, also if it was the first to import from the library, nor
 * for long another document and a hover in it.
 */
import { startPackage } from "@paidia/core/conformance";
import type { Range } from "@paidia/protocol";
import { expecting, select } from "./expect.ts";
import { TOKEN_TYPES } from "./highlighting.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: lsp.check.ts <package-dir>");
const { expect, finish } = expecting();
const stays = "Suspending" in WebAssembly;
console.log(stays ? "one Agda stays" : "an Agda for each check");

const lsp = await startPackage(dir, { roles: ["lsp"], variant: 0 });
let texts = 0;
const check = async (text: string, uri = `playground:///check/lsp${++texts}.agda`) => {
  lsp.open(text, { uri });
  const started = performance.now();
  const diagnostics = await lsp.diagnostics(uri, { timeoutMs: 120_000 });
  return { uri, diagnostics, took: performance.now() - started };
};
const hover = async (uri: string, text: string, needle: string) =>
  JSON.stringify(
    await lsp.request("textDocument/hover", {
      textDocument: { uri },
      position: select(text, needle).start,
    }),
  );
const labels = async (uri: string, text: string, position: Range["start"]) => {
  lsp.open(text, { uri });
  const answer = (await lsp.request("textDocument/completion", {
    textDocument: { uri },
    position,
  })) as { items: { label: string }[] } | { label: string }[] | null;
  return (Array.isArray(answer) ? answer : (answer?.items ?? [])).map(({ label }) => label);
};

/** It takes long the first time, as it reads much of the library. */
const code = `module Stdlib where
open import Data.Nat using (ℕ; _+_)
open import Data.Nat.Properties using (+-comm)
open import Relation.Binary.PropositionalEquality using (_≡_)

swap : (m n : ℕ) → m + n ≡ n + m
swap = +-comm
`;
const first = await check(code);
await hover(first.uri, code, "ℕ");
const started = performance.now();
const shown = await hover(first.uri, code, "ℕ");
const took = performance.now() - started;
expect("a second hover, in under 0.3 s", shown.includes("ℕ : Set") && took < 300, () =>
  JSON.stringify({ shown, took }),
);
{
  // While a line is being written, which does not load.
  const text = `${code}\n`;
  const line = text.split("\n").length - 1;
  const names = await labels(first.uri, `${text}x = `, { line, character: 4 });
  const module = await labels(first.uri, `${text}x = Data.Nat.`, { line, character: 13 });
  expect(
    "completion: the names in scope at the last load that worked, and after a module's name its own",
    names.includes("_+_") &&
      names.includes("swap") &&
      !names.includes("suc") &&
      module.includes("suc") &&
      !module.includes("swap"),
    () => JSON.stringify({ names, module }),
  );
}

{
  const text = `module Names where
open import Data.Nat using (ℕ; suc) renaming (_+_ to _⊕_)
variable 𝔸 : Set
keep : 𝔸 → ℕ → ℕ
keep 𝕩 n = suc (n ⊕ n)
wrong : Set
wrong = keep
`;
  const { uri } = await check(text);
  const lines = text.split("\n");
  const shown = ({ start, end }: Range) =>
    `${start.line}:${lines[start.line]?.slice(start.character, end.character)}`;
  const colours = async () => {
    const answer = (await lsp.request("textDocument/semanticTokens/full", {
      textDocument: { uri },
    })) as { data: number[] } | null;
    let line = 0;
    let character = 0;
    return Array.from({ length: (answer?.data.length ?? 0) / 5 }, (_, i) => {
      const [down = 0, right = 0, length = 0, type = 0] = answer?.data.slice(5 * i) ?? [];
      line += down;
      character = down === 0 ? character + right : right;
      const range = { start: { line, character }, end: { line, character: character + length } };
      return `${shown(range)} ${TOKEN_TYPES[type]}`;
    });
  };
  const got = await colours();
  expect(
    "the colours of names, also where a type is wrong and beside letters of two UTF-16 units",
    got.slice(6, 19).join() ===
      "2:𝔸 variable,3:keep function,3:𝔸 variable,3:ℕ type,3:ℕ type,4:keep function,4:𝕩 variable,4:n variable,4:suc enumMember,4:n variable,4:⊕ function,4:n variable,5:wrong function",
    () => got.join(),
  );
  type Place = { uri: string; range: Range };
  const ask = async (method: string, needle: string, context = {}) => {
    const position = select(text, needle).start;
    const answer = await lsp.request(method, { textDocument: { uri }, position, ...context });
    return [answer ?? []].flat() as Place[];
  };
  const own = await ask("textDocument/definition", "⊕ n");
  const uses = await ask("textDocument/references", "_⊕_", {
    context: { includeDeclaration: true },
  });
  const others = await ask("textDocument/references", "n ⊕", {
    context: { includeDeclaration: false },
  });
  const [suc] = await ask("textDocument/definition", "suc (");
  const library = (await lsp.request("workspace/textDocumentContent", { uri: suc?.uri })) as {
    text: string;
  } | null;
  const there = library?.text.split("\n")[suc?.range.start.line ?? 0] ?? "";
  expect(
    "a name's definition, also in a library's file, and its references",
    own.map(({ range }) => shown(range)).join() === "1:_⊕_" &&
      uses.map(({ range }) => shown(range)).join() === "1:_⊕_,4:⊕" &&
      others.map(({ range }) => `${shown(range)}${range.start.character}`).join() ===
        "4:n17,4:n21" &&
      suc?.uri === "playground://outside/Agda/Builtin/Nat.agda" &&
      there.slice(suc.range.start.character, suc.range.end.character) === "suc",
    () => JSON.stringify({ own, uses, others, suc, there }),
  );
  lsp.open(`${text}(`, { uri });
  const none = await lsp.request("textDocument/semanticTokens/full", { textDocument: { uri } });
  expect(
    "no colours for a text that does not parse: the editor keeps those it has",
    none === null,
    () => JSON.stringify(none),
  );
}

// The diagnostics wait for no question, and in an Agda that stays for no library.
const alone = (await check(code)).took;
const most = stays ? first.took / 2 : 2 * alone;
const soon = (name: string, took: number, right: boolean, got: unknown) =>
  expect(`diagnostics in ${Math.round(took)} ms: ${name}`, right && took < most, () =>
    JSON.stringify({ took, most, got }),
  );
soon("the same text again", alone, true, undefined);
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
const proof = await hover(large.uri, numbers, "proof =");
const goal = await hover(large.uri, numbers, "?");
soon(
  "a type that computes to ten thousand constructors, which hover shows as it is written",
  large.took,
  large.diagnostics.length === 1 &&
    proof.includes("proof : large ≡ large") &&
    goal.includes("?0 : large ≡ large"),
  { diagnostics: large.diagnostics, proof, goal },
);

if (stays) {
  const nat = "open import Agda.Builtin.Nat\nopen import Agda.Builtin.Equality\n";
  const rule =
    "postulate r : (n : Nat) → n + 0 ≡ n\n{-# REWRITE r #-}\np : (n : Nat) → n + 0 ≡ n\np n = refl\n";
  // Each leaves something behind for the next, were it not a fresh Agda's answer.
  const series: [name: string, text: string][] = [
    [
      "goals, a meta and a warning",
      `module Main where\n${nat}f : Nat → Nat\nf zero = ?\nf (suc n) = _\nf n = n\n`,
    ],
    ["a text that does not parse", `module Main where\n${nat}f : Nat → (\n`],
    ["an option", "{-# OPTIONS --type-in-type #-}\nmodule Main where\nx : Set\nx = Set\n"],
    ["the option gone", "module Main where\nx : Set\nx = Set\n"],
    [
      "a rewrite rule",
      `{-# OPTIONS --rewriting #-}\nmodule Main where\n${nat}open import Agda.Builtin.Equality.Rewrite\n${rule}`,
    ],
    ["the rule gone", `module Main where\n${nat}p : (n : Nat) → n + 0 ≡ n\np n = refl\n`],
    ["a postulate, and another name", "module Other where\npostulate A : Set\n          a : A\n"],
    ["the postulate gone", "module Main where\nb : A\nb = a\n"],
    [
      "an import of the text before",
      "module Main where\nopen import {- the text -} Other\nb : A\nb = a\n",
    ],
    ["an error in the middle of a load", `module Main where\n${nat}open import Data.Nat.Nowhere\n`],
    ["the name of a built-in module", "module Agda.Builtin.Nat where\nx : Set₁\nx = Set\n"],
    ["the built-in module", `module Main where\n${nat}x : Nat\nx = Nat\n`],
  ];
  const uri = "playground:///check/series.agda";
  for (const [name, text] of series) {
    const fresh = await startPackage(dir, { roles: ["lsp"], variant: 0 });
    const diagnostics = await fresh.diagnostics(fresh.open(text));
    await fresh.close();
    const got = await check(text, uri);
    expect(
      `as a fresh Agda: ${name}`,
      JSON.stringify(got.diagnostics) === JSON.stringify(diagnostics),
      () => JSON.stringify({ stays: got.diagnostics, fresh: diagnostics }),
    );
  }

  // What `code` imports.
  const reads = "import Data.Nat.Properties\nimport Relation.Binary.PropositionalEquality\n";
  const endless = `module Main where\n${nat}${reads}{-# TERMINATING #-}\nf : Nat → Nat\nf n = f n\np : f 0 ≡ 0\np = refl\n`;
  /** Agda is at it once the pause in typing is over, and the library read. */
  const start = async (ms: number) => {
    lsp.open(endless, { uri });
    await new Promise((resolve) => setTimeout(resolve, ms));
  };
  // The last of the series got a new Agda, so this one is the first to read the library.
  await start(1.5 * first.took);
  const newer = await check(code, uri);
  soon("a newer text than one without an end", newer.took, newer.diagnostics.length === 0, newer);
  await start(2000);
  const checked = check(code, "playground:///check/other.agda");
  const hovered = await hover("playground:///check/other.agda", code, "ℕ");
  const other = await checked;
  const said = JSON.stringify(await lsp.diagnostics(uri));
  // 20 s in all for the one, and the other's own check.
  expect(
    "a text without an end gives way to another document's and a hover in it, and says so",
    other.took < 18_000 + first.took &&
      other.diagnostics.length === 0 &&
      hovered.includes("ℕ : Set") &&
      /took longer/.test(said),
    () => JSON.stringify({ other, hovered, said }),
  );
  const named = await check("module Data.Nat where\nx : Set₁\nx = Set\n", uri);
  expect(
    "as a fresh Agda with the library: the name of a module of it",
    named.diagnostics.map((d) => d.code).join() === "AmbiguousTopLevelModuleName",
    () => JSON.stringify(named),
  );
  expect("no worker was started again", lsp.restarts === 0, () => `${lsp.restarts}`);
}
await lsp.close();
finish();
