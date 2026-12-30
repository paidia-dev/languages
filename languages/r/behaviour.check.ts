/**
 * Checks what the R package promises beyond its examples: R's messages and their lines, the page's hidden
 * code, plots, what a page has not and how R says so, that a run leaves nothing to the next, and the
 * editor's answers. Run by the `r-behaviour` check, under Node.js in the world the sandbox frame gives a
 * worker:
 *
 *   node languages/r/behaviour.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { startPackage } from "@paidia/core/conformance";
import type { Item } from "@paidia/protocol";
import { lateLines } from "../late-lines.check.ts";
import { shown } from "./shown.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

const pkg = await startPackage(dir, { variant: 0 });

interface Range {
  start: { line: number; character: number };
  end: { line: number; character: number };
}

let documents = 0;
const open = (text: string, files: { name: string; text: string }[] = []) =>
  pkg.open(text, {
    uri: `playground:///behaviour/doc${++documents}.R`,
    context: { firstLine: 0, codeStart: 0, afterLength: 0, files },
  });

/** What goes with a run besides its text. */
interface More extends Record<string, unknown> {
  files?: { name: string; text: string }[];
  /** How many lines of the text are the page's own, before the reader's. */
  firstLine?: number;
}

async function produce(output: string, text: string, { files, firstLine = 0, ...more }: More = {}) {
  const uri = open(text, files);
  const { status, items: sent } = await pkg.produce(
    {
      output,
      textDocument: { uri, text, firstLine },
      trigger: output === "run" ? "run" : "demand",
      ...more,
    },
    { timeoutMs: 180_000 },
  );
  const items = shown(sent);
  const text_ = (stream?: string) =>
    items
      .filter((i: Item) => i.kind === "text/x-ansi")
      .map((i: Item) => i.data as { stream: string; text: string })
      .filter((d) => stream === undefined || d.stream === stream)
      .map((d) => d.text)
      .join("");
  return {
    status,
    items,
    all: text_(),
    out: text_("stdout"),
    err: text_("stderr"),
    diagnostics: items
      .filter((i: Item) => i.kind === "application/vnd.playground.diagnostics+json")
      .flatMap((i: Item) => i.data as { range: Range; message: string }[]),
    plots: items.filter((i: Item) => i.kind === "image/svg+xml").map((i: Item) => String(i.data)),
  };
}
const run = (text: string, more?: More) => produce("run", text, more);

/** The position of `|` in `text`, and the text without it. */
function marked(text: string) {
  const at = text.indexOf("|");
  const before = text.slice(0, at).split("\n");
  const position = { line: before.length - 1, character: (before.at(-1) ?? "").length };
  return { textDocument: { uri: open(text.slice(0, at) + text.slice(at + 1)) }, position };
}
async function complete(text: string) {
  const found = (await pkg.request("textDocument/completion", marked(text))) as {
    label: string;
    detail?: string;
  }[];
  return new Map(found.map((i) => [i.label, i.detail]));
}
async function hover(text: string) {
  const found = (await pkg.request("textDocument/hover", marked(text))) as {
    contents: { value: string };
  } | null;
  return found?.contents.value;
}

const failures: string[] = [];
async function check(name: string, body: () => Promise<void>) {
  const started = performance.now();
  try {
    await body();
    console.log(`ok   ${name} (${Math.round(performance.now() - started)} ms)`);
  } catch (error) {
    failures.push(name);
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : error}`);
  }
}

const lines = (found: { diagnostics: { range: Range; message: string }[] }) =>
  found.diagnostics.map((d) => [d.range.start.line, d.message]);

await check("an error in a function is at the line that failed, with R's words", async () => {
  const text =
    "f <- function(x) {\n  x +\n    'a'\n}\ng <- function() f(1)\nprint(1)\ng()\nprint(2)\n";
  const { status, out, err, ...found } = await run(text);
  assert.equal(status, "error");
  assert.equal(out, "[1] 1\n");
  assert.equal(
    err,
    'Error in x + "a" : non-numeric argument to binary operator\nCalls: g -> f\nExecution halted\n',
  );
  assert.deepEqual(lines(found), [
    [1, 'Error in x + "a" : non-numeric argument to binary operator'],
  ]);
});

await check("warnings come after their statement, each at its line", async () => {
  const { status, all, ...found } = await run(
    "f <- function(x) {\n  warning('one')\n  as.integer(x)\n}\nf('a')\ncat('end\\n')\n",
  );
  assert.equal(status, "ok");
  assert.equal(
    all,
    '[1] NA\nWarning messages:\n1: In f("a") : one\n2: In f("a") : NAs introduced by coercion\nend\n',
  );
  assert.deepEqual(lines(found), [
    [1, "one"],
    [2, "NAs introduced by coercion"],
  ]);
});

await check("what precedes a syntax error runs, as with Rscript", async () => {
  const { status, out, err, ...found } = await run("print(1)\nx <- c(1,\n  2 3)\nprint(2)\n");
  assert.equal(status, "error");
  assert.equal(out, "[1] 1\n");
  assert.match(err, /^Error: unexpected numeric constant in:\n/);
  assert.deepEqual(
    lines(found).map(([line]) => line),
    [2],
  );
  const open = await run("f <- function() {\n  1\n");
  assert.equal(open.status, "error");
  assert.match(open.err, /unexpected end of input/);
});

await check(
  "the page's hidden code runs, prints no values, and is named in what it does wrong",
  async () => {
    const hidden = "secret <- 41\nsecret\nh <- function() stop('no')\n";
    const { status, all } = await run(`${hidden}secret + 1\n`, { firstLine: 3 });
    assert.deepEqual([status, all], ["ok", "[1] 42\n"]);

    const own = await run("a <- 1\na\nb <- 2\nb\n", { firstLine: 2 });
    assert.equal(own.out, "[1] 2\n");

    const wrong = await run(`${hidden}1\nh()\n`, { firstLine: 3 });
    assert.deepEqual(lines(wrong), [[3, "In the page's hidden code: Error in h() : no"]]);
    const late = await run(`${hidden}x <- 1\n\nstop('mine')\n`, { firstLine: 3 });
    assert.deepEqual(lines(late), [[5, "Error: mine"]]);
  },
);

await check(
  "a line that R writes field by field is one item, and so is what follows it",
  async () => {
    const { items, out } = await run(
      "print(c(Ada = 91, Alan = 78))\nfor (i in 1:3) { cat(i, ''); Sys.sleep(0.05) }\ncat('\\n')\n",
    );
    assert.deepEqual([items.length, out], [1, " Ada Alan \n  91   78 \n1 2 3 \n"]);
  },
);

await check("each page of a plot is an item, also one that an error leaves", async () => {
  const { items, plots, status } = await run(
    "cat('a')\nplot(1:3)\nlines(3:1)\ncat('b')\nplot.new()\npar(mfrow = c(1, 2))\nplot(1)\nplot(2)\nstop('end')\n",
  );
  assert.equal(status, "error");
  assert.equal(plots.length, 3);
  assert.deepEqual(
    items.slice(0, 3).map((i: Item) => i.kind),
    ["text/x-ansi", "image/svg+xml", "text/x-ansi"],
  );
  for (const plot of plots) assert.match(plot, /^<\?xml|^<svg/);
  assert.ok((plots[0] ?? "").length > 2000, "the plot is drawn");
});

await check(
  "a new device keeps the pages of the one before, and has the size it is given",
  async () => {
    const { plots } = await run(
      "plot(1); invisible(dev.off()); plot(2)\ndev.new(width = 9, height = 4); plot(3)\n",
    );
    assert.deepEqual(
      plots.map((plot) => /viewBox="([^"]*)"/.exec(plot)?.[1]),
      ["0 0 504 504", "0 0 504 504", "0 0 648 288"],
    );
  },
);

await check("plots with grid, plotmath, a raster and other fonts draw", async () => {
  const { status, all, plots } = await run(
    [
      "library(grid)",
      "grid.newpage(); grid.text('Ünï ≤ 日', gp = gpar(fontfamily = 'serif', fontface = 'italic'))",
      "plot(1, main = expression(alpha^2 + sqrt(x[i]) + sum(y, i == 1, n)))",
      "image(volcano, useRaster = TRUE)",
      "png('a.png'); plot(1); invisible(dev.off())",
      "pdf('a.pdf'); plot(1); invisible(dev.off()); file.size('a.pdf') > 1000",
    ].join("\n"),
  );
  // The last is the file a.png, shown as what the program made.
  assert.deepEqual([status, all, plots.length], ["ok", "[1] TRUE\n", 4]);
  for (const plot of plots.slice(2)) assert.match(plot, /data:image\/png;base64/);
});

await check("random numbers are those of every R", async () => {
  const { out } = await run(
    "set.seed(42); runif(2); rnorm(3); sample(10)\nset.seed(1, kind = 'Wichmann-Hill'); runif(1)\n",
  );
  assert.equal(
    out,
    "[1] 0.9148060 0.9370754\n[1] -0.5646982  0.3631284  0.6328626\n [1]  1  8  7  4 10  5  2  9  3  6\n[1] 0.1297134\n",
  );
});

await check("text sorts as in English, dates know the time zones", async () => {
  const { out } = await run(
    [
      "sort(c('b', 'A', 'a', 'B', 'é', 'f'))",
      "toupper('straße é')",
      "format(as.POSIXct('2024-07-01 12:00', tz = 'UTC'), tz = 'America/New_York', usetz = TRUE)",
      "format(as.Date('2024-02-29'), '%A %d %B %Y')",
      "nchar('日本'); Sys.timezone()",
      "",
    ].join("\n"),
  );
  assert.equal(
    out,
    '[1] "a" "A" "b" "B" "é" "f"\n[1] "STRAßE É"\n[1] "2024-07-01 08:00:00 EDT"\n[1] "Thursday 29 February 2024"\n[1] 2\n[1] "UTC"\n',
  );
});

await check("what a page has not says so", async () => {
  for (const [code, says] of [
    ["system('ls')", /a page has no other programs/],
    ["system2('ls', stdout = TRUE)", /a page has no other programs/],
    ["download.file('https://example.org', 'x')", /no network/],
    ["readLines('https://example.org')", /no network/],
    ["socketConnection(port = 80)", /no network/],
    ["install.packages('MASS')", /unable to install packages/],
    ["parallel::mclapply(1:2, identity)", /unable to fork/],
    ["parallel::makeCluster(2)", /no network|no other programs/],
    ["help('mean')", /no help pages/],
    [
      "library(ggplot2)",
      /there is no package called .ggplot2..*\nThis playground has R's base packages, and no other\.\n$/s,
    ],
  ] as const) {
    const { status, err } = await run(`${code}\n`);
    assert.equal(status, "error", code);
    assert.match(err, says, code);
  }
  assert.match((await run("nsl('example.org')\n")).err, /nsl\(\) is not supported/);
});

await check("calls through C nest as deep as natively", async () => {
  const { status, out, err, ...found } =
    await run(`count <- function(n) if (n == 0) 0 else 1 + sapply(n - 1, count)
count(1000)
depth <- 0
f <- function(n) { depth <<- depth + 1; sapply(1, function(i) f(n + 1)) }
tryCatch(f(1), error = function(e) cat(depth, conditionMessage(e), "\\n"))
left <- 0
g <- function(n) {
  on.exit(left <<- left + 1)
  if (n == 0) stop("bottom") else do.call(g, list(n - 1))
}
tryCatch(g(600), error = function(e) cat(conditionMessage(e), left, "\\n"))
w <- function(n) if (n == 0) { warning("low"); "end" } else lapply(1, function(i) w(n - 1))[[1]]
w(600)
h <- function(n) if (n == 0) quit(status = 3) else lapply(1, function(i) h(n - 1))
h(600)
`);
  // What native R prints.
  assert.equal(
    out,
    `[1] 1000
1248 evaluation nested too deeply: infinite recursion / options(expressions=)? 
bottom 601 
[1] "end"
`,
  );
  assert.equal(err, "Warning message:\nIn w(n - 1) : low\nThe program ended with exit status 3.\n");
  assert.deepEqual([status, lines(found)], ["error", [[11, "low"]]]);
});

await check(
  "a run without an end of its calls, or of its memory, ends with an error; the next runs",
  async () => {
    const deep = await run("f <- function(n) f(n + 1)\nf(1)\n");
    assert.equal(deep.status, "error");
    assert.match(deep.err, /nested too deeply/);
    // R's own stack is full before R has counted 5000 expressions: also an error that a program can catch.
    const caught = await run(
      "print.a <- function(x, ...) print(x)\ntryCatch(print(structure(1, class = 'a')), error = function(e) cat(conditionMessage(e)))\n",
    );
    assert.equal(caught.status, "ok");
    assert.match(caught.out, /C stack usage/);
    const full = await run("x <- list()\nfor (i in 1:1e4) x[[i]] <- numeric(1e7) + i\n");
    assert.equal(full.status, "error");
    assert.match(full.err, /cannot allocate|memory/);
    assert.equal((await run("exists('x')\n")).out, "[1] FALSE\n");
  },
);

await check("quit() ends the program with its status", async () => {
  assert.equal((await run("cat('a'); quit(); cat('b')\n")).status, "ok");
  const { status, err } = await run("quit(status = 3)\n");
  assert.deepEqual([status, err], ["error", "The program ended with exit status 3.\n"]);
});

await check("nothing of a run reaches the next, whatever it did", async () => {
  // All that a program can see of R and its files, but the clock and what the memory holds.
  const look = `print(ls(all.names = TRUE)); print(search()); print(loadedNamespaces()); print(getwd())
print(Sys.getenv()); str(options()); str(par("mfrow")); dev.off(); print(dev.list()); print(showConnections())
print(names(getLoadedDLLs())); print(Sys.umask()); print(commandArgs()); print(exists(".Random.seed"))
for (at in c("/", "/app", "/tmp", tempdir(), "/dev", "/plots", "/usr/share"))
  print(file.info(list.files(at, all.files = TRUE, full.names = TRUE))[c("size", "isdir", "mode")])
print(file.exists("/usr/lib/R/library/stats/DESCRIPTION")); print(mean(1:3)); print(Sys.getlocale())
print(readLines("stdin")); set.seed(1); print(runif(1)); f <- function(n) if (n) sapply(n - 1, f) else "deep"; f(300)
`;
  // Each part on its own, so that one that fails does not keep the others from their work.
  const wreck = [
    "x <- 1; .hidden <- 2; set.seed(3); options(digits = 3, device = NULL)",
    'Sys.setenv(TZ = "Asia/Tokyo", MINE = "1"); Sys.setlocale("LC_ALL", "C"); Sys.umask("077")',
    'library(splines); library(stats4); library(tools); setClass("P", representation(a = "numeric"))',
    'mean <- function(...) "mine"; assignInNamespace("sd", function(...) "mine", "stats")',
    'registerS3method("print", "numeric", function(x, ...) cat("mine"))',
    'left <- file("/app/left.txt", "w"); writeLines("left", left); sink("/tmp/sink.txt")',
    'svg("/app/a.svg"); par(mfrow = c(2, 2)); plot(1); png("/app/a.png"); plot(2)',
    'writeLines("changed", "/dev/stdin")',
    'dir.create("/app/d/e", recursive = TRUE); file.symlink("/usr", "/app/link")',
    'Sys.chmod("/app", "0000"); setwd("/tmp")',
    "big <- numeric(3e7) + 1",
    "close(stdin())",
    'unlink("/app", recursive = TRUE)',
    'unlink("/tmp", recursive = TRUE)',
    'unlink("/plots", recursive = TRUE)',
    'unlink("/dev", recursive = TRUE)',
    "addTaskCallback(function(...) TRUE); reg.finalizer(globalenv(), print, TRUE)",
    "options(warn = 2)",
  ]
    .map((part) => `try({ ${part} }, silent = TRUE)\n`)
    .concat("f <- function(n) if (n) sapply(n - 1, f) else stop('in the deep'); f(300)\n")
    .join("");
  const input = { stdin: "a line\n", argv: ["one"] };
  const before = await run(look, input);
  assert.match(before.out, /"a line"[\s\S]*0\.2655087[\s\S]*"deep"/);
  for (const program of [wreck, "repeat stop(1)\n", "quit(status = 4)\n", wreck]) {
    assert.equal((await run(program, { argv: ["two"] })).status, "error");
    const after = await run(look, input);
    assert.equal(after.all, before.all);
  }
});

await check("two runs at once do not mix", async () => {
  const program = (n: number) =>
    `x <- ${n}; set.seed(${n}); options(digits = ${n + 2}); for (i in 1:3) cat(x, ''); pi\nplot(${n})\n`;
  const [a, b] = await Promise.all([run(program(1)), run(program(4))]);
  assert.deepEqual([a.out, b.out], ["1 1 1 [1] 3.14\n", "4 4 4 [1] 3.14159\n"]);
  assert.deepEqual([a.plots.length, b.plots.length], [1, 1]);
});

await check("a file beside the program is there to read", async () => {
  const { out } = await run("sum(read.csv('data.csv')$n)\n", {
    files: [{ name: "data.csv", text: "n\n1\n2\n" }],
  });
  assert.equal(out, "[1] 3\n");
});

await check("the tree has a call's parts, and a syntax error its place", async () => {
  const { items, status } = await produce("tree", "x <- f(1, b = 2)\n");
  assert.equal(status, "ok");
  assert.equal(items.length, 1);
  assert.match(JSON.stringify(items), /"label":"<-".*"label":"f\(\)".*"label":"b = 2"/);
  // As long as two letters in the document, one for R.
  const plain = await produce("tree", "c('xx', f(1))\n");
  const wide = await produce("tree", "c('😀', f(1))\n");
  assert.equal(JSON.stringify(wide.items).replaceAll("😀", "xx"), JSON.stringify(plain.items));
  // R's tab ends at column 8, and is one character of the document.
  const tab = await produce("tree", "\tc('xx', f(1))\n");
  assert.equal(
    JSON.stringify(tab.items),
    JSON.stringify(plain.items).replace(/"character":(\d+)/g, (_, n) => `"character":${+n + 1}`),
  );
  const wrong = await produce("tree", "x <- (\n");
  assert.deepEqual([wrong.status, wrong.diagnostics.length], ["error", 1]);
});

await check("the editor: completion, hover and arguments, of R's and of the text's", async () => {
  const names = await complete("rows <- 1\nro|\n");
  for (const name of ["rows", "round", "rowSums"]) assert.ok(names.has(name), name);
  assert.ok((await complete("lm(y ~ x, we|)")).has("weights"));
  assert.ok(
    (await complete("stats::rno|")).has("rnorm") ||
      (await complete("stats::rno|")).has("stats::rnorm"),
  );
  assert.ok((await complete("rows <- 1\nmtcars$cy|\n")).has("cyl"));
  for (const text of ["df <- data.frame(id = 1)\ndf$|\n", "df$|\n", "x@|\n"])
    for (const name of (await complete(text)).keys()) assert.doesNotMatch(name, /[$@]$/, text);
  assert.match((await hover("sd|(1:3)\n")) ?? "", /standard deviation/);
  assert.match(
    (await hover("half <- function(n) n / 2\nhal|f(2)\n")) ?? "",
    /half <- function\(n\)/,
  );
  assert.equal(await hover("# me|an\n"), undefined);
});

await check("the editor knows the functions of a file that the text sources", async () => {
  const text = 'source("names.R")\nhello(1)\nother(2)\n';
  const files = [
    { name: "names.R", text: 'source("more/names.R")\nhello <- function(x) x\n' },
    { name: "more/names.R", text: "other <- function(x) x\n" },
    { name: "unused.R", text: "third <- function(x) x\n" },
  ];
  const marks = async (code: string, beside: typeof files) =>
    ((await pkg.diagnostics(open(code, beside))) as { message: string }[]).map((d) => d.message);
  assert.deepEqual(await marks(text, files), []);
  assert.deepEqual(await marks("third(1)\n", files), ['could not find function "third"']);
  assert.deepEqual(await marks(text, []), [
    'could not find function "hello"',
    'could not find function "other"',
  ]);
});

await check("one that printed much and then computes shows each line as it prints it", async () => {
  const text = [
    'for (i in 1:600) cat(i, "\\n")',
    "start <- Sys.time()",
    "while (Sys.time() - start < 0.5) {}",
    'cat("step\\n")',
    'cat("loss\\n")',
    "repeat {}",
  ].join("\n");
  assert.equal(await lateLines(pkg, text, 600), "step loss");
});

await pkg.close();
if (failures.length > 0) {
  console.log(`${failures.length} failed`);
  process.exit(1);
}
