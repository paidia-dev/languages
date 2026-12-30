/**
 * Checks that the reader's input reaches an R program: the `run` output takes `stdin` and `argv`, and the
 * program reads the first with `file("stdin")`, `readline()`, `scan()` and `stdin()`, the second with
 * `commandArgs()`. Run by the `r-input` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/r/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** What `text` prints, run with the reader's input. */
async function printed(text: string, input: { stdin?: string; argv?: string[] }) {
  const uri = pkg.open(text, { uri: "playground:///check/input.R" });
  const result = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run", ...input },
    { timeoutMs: 120_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  // An item with the `id` of an earlier one takes its place.
  const items = result.items.filter(
    (i, at, all) => !i.id || !all.slice(at + 1).some((later) => later.id === i.id),
  );
  return `${result.status} ${items
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => (i.data as { stream: string; text: string }).text)
    .join("")}`;
}

let failed = 0;
async function expect(name: string, run: () => Promise<string>, want: string) {
  const got = await run();
  if (got === want) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
  }
}

await expect(
  "a line and an argument reach the program",
  () =>
    printed('cat(readLines(file("stdin")), commandArgs(TRUE), sep = "|")\n', {
      stdin: "Ada é\nrest\n",
      argv: ["two words", "-x", "日本", "--args"],
    }),
  "ok Ada é|rest|two words|-x|日本|--args",
);
await expect(
  "readline() asks and takes a line, scan() takes numbers",
  () =>
    printed(
      'name <- readline("Name? ")\nn <- scan(stdin(), n = 2, quiet = TRUE)\ncat(name, sum(n), "\\n")\nreadline()\n',
      { stdin: "Grace\n3 4\nlast\n" },
    ),
  'ok Name? \nGrace 7 \n\n[1] "last"\n',
);
await expect(
  "with no input the program sees none, and no arguments",
  () => printed('readLines(file("stdin"))\ncommandArgs(TRUE)\ninteractive()\n', {}),
  "ok The program runs without input.\ncharacter(0)\ncharacter(0)\n[1] FALSE\n",
);
for (const stdin of [undefined, ""])
  await expect(
    `readline() without input (${JSON.stringify(stdin)}) answers "" and takes no line of the program`,
    () =>
      printed(
        'name <- readline("Name? ")\ncat("[", name, "]\\n", sep = "")\nf <- function() { n <- readline(); nchar(n) }\nf()\ncat("after\\n")\n',
        stdin === undefined ? {} : { stdin },
      ),
    "ok The program runs without input.\nName? \n[]\n\n[1] 0\nafter\n",
  );
await expect(
  "the next run does not see the last run's input, files, options or packages",
  async () => {
    await printed(
      'writeLines(readLines(file("stdin")), "left.txt"); options(digits = 3); library(grid); x <- 1; set.seed(1); print(1)\n',
      { stdin: "over\n" },
    );
    return printed(
      'readLines(file("stdin"))\nlist.files()\npi\nexists("x")\nexists(".Random.seed")\n"package:grid" %in% search()\n',
      {},
    );
  },
  'ok The program runs without input.\ncharacter(0)\n[1] "main.R"\n[1] 3.141593\n[1] FALSE\n[1] FALSE\n[1] FALSE\n',
);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
