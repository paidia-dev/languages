/**
 * Checks a package made with R packages (engines.r's `libraries' and `sources'): a program uses published ones
 * and the site's own, in a run and in the editor. Run by the `r-libraries` check, under Node.js in the world
 * the sandbox frame gives a worker:
 *
 *   node languages/r/libraries.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { startPackage } from "@paidia/core/conformance";
import type { Item } from "@paidia/protocol";
import { shown } from "./shown.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: libraries.check.ts <package-dir>");

const pkg = await startPackage(dir, { variant: 0 });

let documents = 0;
const open = (text: string) =>
  pkg.open(text, { uri: `playground:///libraries/doc${++documents}.R` });

/** Runs a program that must end well; what it prints, and its plots. */
async function run(text: string) {
  const { status, items: sent } = await pkg.produce(
    { output: "run", textDocument: { uri: open(text) }, trigger: "run" },
    { timeoutMs: 180_000 },
  );
  const items = shown(sent);
  const out = items
    .filter((i: Item) => i.kind === "text/x-ansi")
    .map((i: Item) => (i.data as { text: string }).text)
    .join("");
  assert.equal(status, "ok", out);
  return {
    out,
    plots: items.filter((i: Item) => i.kind === "image/svg+xml").length,
  };
}

/** The editor's answer at `|` in `text`. */
async function ask(method: string, text: string): Promise<string> {
  const at = text.indexOf("|");
  const before = text.slice(0, at).split("\n");
  const position = { line: before.length - 1, character: (before.at(-1) ?? "").length };
  const uri = open(text.slice(0, at) + text.slice(at + 1));
  return JSON.stringify(await pkg.request(method, { textDocument: { uri }, position }));
}

// Two texts at once that name a package: the second waits for it too, and no function is unknown.
const texts = ["library(ggplot2)\nggplot(mpg)\n", "library(ggplot2)\ngeom_point()\nno_such()\n"];
const found = await Promise.all(
  texts.map((text) => pkg.diagnostics(open(text), { timeoutMs: 180_000 })),
);
assert.deepEqual(
  found.map((ds) =>
    (ds as { range: { start: { line: number } } }[]).map((d) => d.range.start.line),
  ),
  [[], [2]],
);

// A site's own, whose C function was compiled with it, and what it imports.
assert.deepEqual(
  await run("library(greetings)\ngreet('Ada', loud = TRUE)\nvowels(c('Ada', 'xyz'))\n"),
  {
    out: '[1] "HELLO, ADA!"\n[1] 2 0\n',
    plots: 0,
  },
);
// It has a C function of the same name as nnet: each package calls its own, in every order. The second run finds
// the libraries of the first still loaded.
for (const names of ["nnet greetings", "greetings nnet"]) {
  const program = names.replace(/\w+ ?/g, (name) => `library(${name.trim()})\n`);
  const fit = "set.seed(1); nnet(dist ~ speed, cars, size = 1, linout = TRUE, trace = FALSE)$n\n";
  assert.equal((await run(`${program}answer()\n${fit}`)).out, "[1] 42\n[1] 1 1 1\n", names);
}
assert.match(
  await ask("textDocument/hover", "library(greetings)\ngre|et('Ada')\n"),
  /makes a greeting/,
);
assert.match(
  await ask("textDocument/completion", "library(greetings)\nvow|\n"),
  /"label":"vowels"/,
);

// Published ones, with functions in C, C++ and Fortran.
assert.deepEqual(
  await run(
    [
      "library(dplyr, warn.conflicts = FALSE)",
      "library(ggplot2)",
      "starwars |> count(species, sort = TRUE) |> head(2) |> as.data.frame()",
      "ggplot(mpg, aes(displ, hwy, colour = class)) + geom_point() + geom_smooth(method = 'lm', formula = y ~ x)",
      "",
    ].join("\n"),
  ),
  { out: "  species  n\n1   Human 35\n2   Droid  6\n", plots: 1 },
);
assert.match(await ask("textDocument/completion", "library(ggplot2)\ngeom_vio|\n"), /geom_violin/);
assert.match(await ask("textDocument/hover", "library(dplyr)\nmuta|te(cars)\n"), /mutate/);
for (const [name, program, out] of [
  ["MASS", "coef(rlm(stack.loss ~ ., stackloss))[[1]] |> round(2)", "[1] -41.03\n"],
  ["Matrix", "sum(solve(Matrix(c(2, 0, 0, 4), 2, sparse = TRUE)))", "[1] 0.75\n"],
  ["survival", "survfit(Surv(time, status) ~ 1, aml)$surv[1:2] |> round(3)", "[1] 0.913 0.826\n"],
  [
    "nlme",
    "fixef(lme(distance ~ age, Orthodont, ~ 1 | Subject)) |> unname() |> round(3)",
    "[1] 16.761  0.660\n",
  ],
  ["mgcv", "round(sum(gam(dist ~ s(speed), data = cars)$edf), 2) > 2", "[1] TRUE\n"],
  ["rpart", "nrow(rpart(Kyphosis ~ Age + Number + Start, kyphosis)$frame)", "[1] 9\n"],
  ["cluster", "table(pam(c(1, 2, 9, 10), 2)$clustering) |> as.vector()", "[1] 2 2\n"],
  ["boot", "set.seed(1); boot(1:9, \\(x, i) mean(x[i]), 9)$t0", "[1] 5\n"],
] as const)
  assert.equal(
    (await run(`library(${name})\n${program}\n`)).out.split("\n").slice(-2).join("\n"),
    out,
    name,
  );
assert.equal((await run("library(lattice)\nxyplot(mpg ~ wt | factor(cyl), mtcars)\n")).plots, 1);

await pkg.close();
console.log("ok");
