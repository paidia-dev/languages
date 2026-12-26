/**
 * Builds what the e2e tests serve, into `.cache/e2e` (or the given
 * directory): the built playgrounds directory at its root (the frames, the
 * element, every language package, `index.json`, `headers.json`), the
 * framework's harness page (`index.html` and `harness.js`), and the small pages
 * the specs of scopes, of chat items, of Rocq's and Abella's steps, of Python's packages, of
 * notebooks, of the BEAM's threads, of Java's input and of web pages load.
 *
 * Two environment variables name what Nix built (the dev shell's `e2e` sets them):
 *
 *   PLAYGROUNDS_DIR  the playgrounds directory (`lib.mkPlaygrounds`), with the
 *                    specs' own packages: `nix build .#e2e-playgrounds`
 *   E2E_HARNESS      the framework's `packages.test-harness`: `nix build .#test-harness`
 *
 *   node tests/prepare.ts [out]
 */
import { execFileSync } from "node:child_process";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { NOTEBOOKS, notebookBody } from "./notebook.ts";

const root = join(import.meta.dirname, "..");
const out = process.argv[2] ?? join(root, ".cache", "e2e");
const playgrounds = process.env["PLAYGROUNDS_DIR"];
const harness = process.env["E2E_HARNESS"];
if (!playgrounds || !harness) {
  throw new Error("PLAYGROUNDS_DIR and E2E_HARNESS name the built directory and the harness");
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
// Store files are read-only; a later prepare removes this directory.
await cp(playgrounds, out, { recursive: true, dereference: true });
await cp(harness, out, { recursive: true, dereference: true });
execFileSync("chmod", ["-R", "u+w", out]);

const page = (title: string, body: string[], head: string[] = []) =>
  [
    "<!doctype html>",
    '<html lang="en">',
    `<head><meta charset="utf-8"><title>${title}</title>`,
    ...head,
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    ...body,
    "</main></body>",
    "</html>",
    "",
  ].join("\n");

// The files beside the code: `files.spec.ts` puts a playground of each language here.
await writeFile(join(out, "files.html"), page("Files beside the code", []));

// Scopes: playgrounds share an engine only within one (the framework's D63).
await writeFile(
  join(out, "scope.html"),
  page("Playgrounds scope test", [
    '<paidia-playground id="a" language="javascript" base="/" scope="a">',
    '  Object.prototype.leak = "seen"; console.log("set");',
    "</paidia-playground>",
    '<paidia-playground id="b" language="javascript" base="/" scope="b">',
    "  console.log(String(({}).leak));",
    "</paidia-playground>",
    '<paidia-playground id="c" language="javascript" base="/" scope="a">',
    "  console.log(String(({}).leak));",
    "</paidia-playground>",
  ]),
);

// A chat's items (D65), with a language that has steps: a proof whose steps a
// `for` element draws.
await writeFile(
  join(out, "chat.html"),
  page(
    "Playgrounds chat test",
    [
      '<paidia-playground id="proof" language="logic" base="/" chrome="none" scope="chat">',
      "  a /\\ b |- b /\\ a",
      "</paidia-playground>",
      '<paidia-output id="steps" for="proof" output="steps"></paidia-output>',
    ],
    ['<link rel="stylesheet" href="/element/playground.css">'],
  ),
);
// Rocq's steps (the framework's D95): the step controls over a proof, and a lemma whose
// check lasts long enough that the bar of what is still checked is seen.
await writeFile(
  join(out, "rocq.html"),
  page(
    "Rocq steps test",
    [
      '<paidia-playground id="proof" language="rocq" base="/" toolbar="run step-back step step-to">',
      "<pre><code>Lemma add_zero : forall n : nat, n + 0 = n.",
      "Proof.",
      "  intros n. induction n as [| k IH].",
      "  - reflexivity.",
      "  - simpl. rewrite IH. reflexivity.",
      "Qed.",
      "",
      "Lemma slow : 1000 * 30 = 30000.",
      "Proof. reflexivity. Qed.",
      "</code></pre>",
      "</paidia-playground>",
    ],
    ['<link rel="stylesheet" href="/element/static.css">'],
  ),
);
// Abella's steps (docs/plan.md L56): the step controls over a proof.
await writeFile(
  join(out, "abella.html"),
  page(
    "Abella steps test",
    [
      '<paidia-playground id="proof" language="abella" base="/" toolbar="run step-back step step-to">',
      "<pre><code>Kind nat type.",
      "Type z nat.",
      "Type s nat -> nat.",
      "Define plus : nat -> nat -> nat -> prop by",
      "  plus z N N ;",
      "  plus (s M) N (s K) := plus M N K.",
      "",
      "Theorem right_zero : forall M K, plus M z K -> plus K z M.",
      "induction on 1. intros. case H1.",
      "  search.",
      "  apply IH to H2. search.",
      "</code></pre>",
      "</paidia-playground>",
    ],
    ['<link rel="stylesheet" href="/element/static.css">'],
  ),
);
// Python with packages (docs/plan.md L28): numpy computes, matplotlib's figure is an image.
await writeFile(
  join(out, "python-packages.html"),
  page(
    "Python packages test",
    [
      '<paidia-playground id="plot" language="python-packages" base="/">',
      "<pre><code>import matplotlib.pyplot as plt",
      "import numpy as np",
      "",
      "x = np.linspace(0, 2 * np.pi, 50)",
      'print("points:", len(x))',
      "plt.plot(x, np.sin(x))",
      "plt.show()",
      "</code></pre>",
      "</paidia-playground>",
    ],
    ['<link rel="stylesheet" href="/element/static.css">'],
  ),
);
// A notebook of each language with sessions (docs/plan.md L66).
for (const [language, notebook] of Object.entries(NOTEBOOKS))
  await writeFile(
    join(out, `notebook-${language}.html`),
    page(`${language} notebook test`, notebookBody(language, notebook), [
      '<link rel="stylesheet" href="/element/static.css">',
    ]),
  );
// Erlang and Elixir on the BEAM (docs/plan.md L45), which needs an isolated frame: the harness
// page opens none, the element does.
const beam = (language: string, text: string[], tests?: string[]) =>
  writeFile(
    join(out, `${language}.html`),
    page(
      `${language} on the BEAM test`,
      [
        `<paidia-playground id="program" language="${language}" base="/" toolbar="run check stop format">`,
        ...(tests ? [`<template data-tests>${tests.join("\n")}</template>`] : []),
        `<pre><code>${text.join("\n")}`,
        "</code></pre>",
        "</paidia-playground>",
      ],
      ['<link rel="stylesheet" href="/element/static.css">'],
    ),
  );
await beam("erlang", [
  "main(_) -&gt;",
  '    io:format("~p ~w~n", [re:run("abc", "b+"), length(integer_to_list(1 bsl 500))]).',
]);
await beam(
  "elixir",
  [
    "defmodule Shape do",
    "  def area({:square, side}), do: side*side",
    "end",
    "",
    'IO.puts("area #{Shape.area({:square, 3})}")',
    "Task.await(Task.async(fn -&gt; Enum.sum(1..10) end)) |&gt; IO.inspect()",
  ],
  [
    "defmodule ShapeTest do",
    "  use ExUnit.Case",
    '  test "a square", do: assert Shape.area({:square, 2}) == 4',
    '  test "a circle", do: assert Shape.area({:circle, 1}) &gt; 3',
    "end",
  ],
);
// Java asks for each line its program reads (docs/plan.md L38, the framework's D97).
await writeFile(
  join(out, "java.html"),
  page(
    "Java input test",
    [
      '<paidia-playground id="ask" language="java" base="/">',
      "<pre><code>void main() {",
      "    var in = new Scanner(System.in);",
      '    IO.print("How many? ");',
      "    var count = in.nextInt();",
      "    in.nextLine();",
      '    IO.print("Name? ");',
      "    var name = in.nextLine();",
      '    IO.println((name + " ").repeat(count) + in.hasNext());',
      "}",
      "</code></pre>",
      "</paidia-playground>",
    ],
    ['<link rel="stylesheet" href="/element/static.css">'],
  ),
);
// Web pages (docs/plan.md L68): HTML, CSS with its markup in a file, and the page of a PHP program,
// shown without the text it is printed as.
const escaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
await writeFile(
  join(out, "html.html"),
  page(
    "Web pages test",
    [
      '<paidia-playground id="page" language="html" base="/">',
      `<pre><code>${escaped(
        '<button type="button" class="save">Save</button>\n<table><tr><td>One</table>\n<style>\n.save { color: rgb(1, 2, 3) }\n</style>',
      )}</code></pre>`,
      "</paidia-playground>",
      '<paidia-playground id="rules" language="css" base="/" notes>',
      "<pre><code>.note { color: rgb(1, 2, 3) }</code></pre>",
      `<template data-file="index.html">${escaped('<p class="note">Given</p>')}</template>`,
      "</paidia-playground>",
      '<paidia-playground id="printed" language="php" base="/" tabs="run.page">',
      `<pre><code>${escaped('<!doctype html>\n<html lang="en">\n<title>Sum</title>\n<p><?= 6 * 7 ?></p>\n</html>')}</code></pre>`,
      "</paidia-playground>",
    ],
    ['<link rel="stylesheet" href="/element/static.css">'],
  ),
);
console.log(`prepared ${out}`);
