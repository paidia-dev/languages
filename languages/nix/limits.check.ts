/**
 * Checks what a run does beyond the examples: what a page cannot do is refused in plain words, never
 * answered wrongly; input, arguments and the files beside the code reach Nix; an evaluation that
 * does not end stops at its limit or on Stop; recursion that is too deep and a full memory end in
 * words, and leave the next run a fresh evaluator; runs of several documents do not mix; 200 runs
 * hold no memory; lines count from the reader's first. Run by the `nix-limits` check, under Node.js
 * in the world the sandbox frame gives a worker:
 *
 *   node languages/nix/limits.check.ts <package-dir>
 */
import { stripVTControlCharacters } from "node:util";
import { type Given, type Shown, startRuns } from "../runs.check.ts";
import { LIMIT_SECONDS } from "./evaluate.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: limits.check.ts <package-dir>");
const { expect, together, open, produce, report, close } = await startRuns(dir, ".nix");

const text = ({ printed }: Shown) => stripVTControlCharacters(printed);

/** Tries an exponential number of ways, in level memory. */
const ENDLESS = `builtins.match "(a*)*b" "${"a".repeat(40)}"\n`;
const began = performance.now();
const late = produce(open(ENDLESS), "run");

/** Expressions that end in an error, and what it says. */
const refused: [name: string, code: string, words: string, given?: Given][] = [
  [
    "a file from the network",
    'builtins.readFile (builtins.fetchurl "https://example.org/x")',
    "cannot fetch 'https://example.org/x': a page has no network",
  ],
  [
    "an archive from the network",
    'import (fetchTarball "https://example.org/x.tar.gz")',
    "cannot fetch 'https://example.org/x.tar.gz': a page has no network",
  ],
  [
    "a Git repository",
    'fetchGit "https://example.org/x.git"',
    "cannot run 'git': a page runs no other program",
  ],
  [
    "a flake",
    'builtins.getFlake "github:NixOS/nixpkgs"',
    "a page has no network",
    { argv: ["--extra-experimental-features", "flakes"] },
  ],
  [
    "a value out of something built",
    'import (derivation { name = "x"; system = builtins.currentSystem; builder = "/bin/sh"; })',
    "because the option 'allow-import-from-derivation' is disabled",
  ],
  [
    "a path into a store that is not there",
    'builtins.storePath "/nix/store/0c1imb2ax4kg0n4hkqjbiv3zdaqxngp8-x"',
    "path '/nix/store/0c1imb2ax4kg0n4hkqjbiv3zdaqxngp8-x' is not in the store of this page",
  ],
  [
    "the packages of nixpkgs",
    "(import <nixpkgs> { }).hello",
    "a page has no nixpkgs packages: of nixpkgs it has the library, import <nixpkgs/lib>",
  ],
  [
    "nixpkgs' maintainers",
    "(import <nixpkgs/lib>).maintainers.x",
    "a page has nixpkgs' library without the list of maintainers",
  ],
  ["a file that is not there", "import ./absent.nix", "path '/page/absent.nix' does not exist"],
  ["a value that needs itself", "let x = x; in x", "infinite recursion encountered"],
  [
    "calls that nest without an end",
    "let f = n: 1 + f (n + 1); in f 0",
    "stack overflow; max-call-depth exceeded",
  ],
  [
    "an argument that Nix does not have",
    "1",
    "unrecognised flag '--absent'",
    { argv: ["--absent"] },
  ],
];
for (const [name, code, words, given = {}] of refused)
  await expect(name, `${code}\n`, ["run"], given, (run) => {
    return run.status === "error" && text(run).includes(words);
  });

/** Expressions, and what is printed. */
const answers: [name: string, code: string, printed: string, given?: Given][] = [
  ["calls nested 9000 deep", "let f = n: if n == 0 then 0 else 1 + f (n - 1); in f 9000", "9000"],
  [
    "an argument from the input",
    "{ name }: name",
    '"Ada\\n"',
    { stdin: "Ada\n", argv: ["--arg-from-stdin", "name"] },
  ],
  ["a part of the value", "{ a.b = [ 1 2 ]; }", "[ 1 2 ]", { argv: ["-A", "a.b"] }],
  [
    "files beside the code",
    "[ (import ./own.nix 2) (builtins.readFile ./data.txt) ]",
    '[ 4 "é\\n" ]',
    {
      context: [
        { role: "file", name: "own.nix", text: "x: x * 2\n" },
        { role: "file", name: "data.txt", text: "é\n" },
      ],
    },
  ],
  ["nothing of the machine", 'map builtins.getEnv [ "USER" "HOME" ]', '[ "" "/page" ]'],
];
for (const [name, code, printed, given = {}] of answers)
  await expect(name, `${code}\n`, ["run"], given, (run) => {
    return run.status === "ok" && text(run) === `${printed}\n`;
  });

await expect(
  "lines count from the reader's first, and a hidden line is named",
  "let\n  f = x: x + 1;\nin\nf\n  { }\n",
  ["run"],
  { firstLine: 3 },
  (run) => {
    const printed = text(run);
    return printed.includes("at /page/main.nix:hidden line 2:10:") && !/^ +[-0] *\|/m.test(printed);
  },
);
await expect(
  "a full memory ends the run and is said",
  "builtins.foldl' (l: _: l ++ l) [ 1 ] (builtins.genList (x: x) 40)\n",
  ["run"],
  {},
  (run) => run.status === "error" && /out of memory/.test(text(run)),
);
await expect(
  "the run after it is a fresh one",
  "1 + 1\n",
  ["run"],
  {},
  (run) => text(run) === "2\n",
);
await expect(
  "a flood is cut, and says so",
  'let twice = s: s + s; go = n: if n == 0 then "x" else twice (go (n - 1)); in go 25\n',
  ["run", "json"],
  {},
  (run, json) =>
    run.status === "ok" &&
    run.printed.endsWith(" characters are printed; the rest is not.\n") &&
    json.code.length === 2 ** 19 &&
    json.plain === "This is the start: 524,288 of 33,554,434 characters.\n",
);

const lib = (n: number) => `(import <nixpkgs/lib>).genList (x: x + ${n}) 3\n`;
await together(
  { text: ENDLESS },
  [
    [lib(1), "json", {}, (one) => JSON.stringify(JSON.parse(one.code)) === "[1,2,3]"],
    [lib(5), "json", {}, (other) => JSON.stringify(JSON.parse(other.code)) === "[5,6,7]"],
  ],
  { text: '"again"\n', right: (shown) => text(shown) === '"again"\n' },
);

{
  const started = performance.now();
  const uri = open(lib(0));
  const used: number[] = [];
  let right = 0;
  for (let i = 1; i <= 200; i++) {
    const { status } = await produce(uri, "run");
    if (status === "ok") right++;
    if (i % 50 === 0) used.push(Math.round(process.memoryUsage.rss() / 2 ** 20));
  }
  const [first = 0, , , last = 0] = used;
  report(
    `200 runs in a row hold no memory (${used.join(", ")} MB)`,
    right === 200 && last < first + 300,
    started,
    [right, used],
  );
}

const stopped = await late;
report(
  "an evaluation that does not end stops at its limit",
  stopped.status === "error" &&
    stopped.printed.endsWith(`Stopped after ${LIMIT_SECONDS} seconds.\n`),
  began,
  stopped,
);
await close();
