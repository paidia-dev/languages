/**
 * Checks that the package says what Elpi's own command says, in both variants. Run by the
 * `elpi-native` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/elpi/native.check.ts <package-dir> <native-dir>
 *
 * - The programs of Elpi's test suite, and some more, print the same and end the same as under
 *   `elpi -test`; one with an error has the same one, at the same line, and the same warnings.
 * - Queries have the answers of Elpi's REPL, all of them and in the same order, with the same
 *   constraints, or the same error.
 * - Programs that read their input read the same, up to its end and after it.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";
import { placed } from "./program.ts";

const [dir, native] = process.argv.slice(2);
if (!dir || !native) throw new Error("usage: native.check.ts <package-dir> <native-dir>");

const tests = join(native, "tests");
const work = mkdtempSync(join(tmpdir(), "elpi-"));

interface Item {
  kind: string;
  data: unknown;
}
interface Diagnostic {
  range: { start: { line: number } };
  severity: number;
  message: string;
}
interface Table {
  columns: string[];
  rows: string[][];
}

let failed = 0;
let compared = 0;
function expect(name: string, got: unknown, want: unknown) {
  compared++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failed++;
  console.log(`FAIL ${name}\n  got    ${JSON.stringify(got)}\n  wanted ${JSON.stringify(want)}`);
}

const squeeze = (text: string) => text.replace(/\s+/g, " ").trim();

/** A program that takes longer than this, in ms, is left out: the time is the machine's. */
const LONG = 2000;

/** What the command prints, and how it ends; undefined when it takes too long. */
function command(cwd: string, args: string[], input: string) {
  const { error, status, stdout, stderr } = spawnSync(join(native as string, "bin/elpi"), args, {
    cwd,
    input,
    encoding: "utf8",
    timeout: LONG,
    maxBuffer: 2 ** 28,
  });
  // It may not read all of its input.
  if (error && (error as NodeJS.ErrnoException).code !== "EPIPE") {
    if ((error as NodeJS.ErrnoException).code === "ETIMEDOUT") return undefined;
    throw error;
  }
  return { ok: status === 0, stdout, stderr };
}

/** The first error on stderr, with the line it is at if it is in `file`. */
function complaint(stderr: string, file: string) {
  const fatal = /^Fatal error: exception (.*)$/m.exec(stderr)?.[1];
  if (fatal) return { message: fatal, line: null };
  const placedAt = /^Error: File "([^"]*)", line (\d+), .*:\n([\s\S]*?)(?:\n\n|\s*$)/m.exec(stderr);
  if (placedAt) {
    const [, source = "", line = "", message = ""] = placedAt;
    return {
      message: message.replace(/^\w+: /, ""),
      line: source.endsWith(file) ? Number(line) : null,
      source,
    };
  }
  const plain = /^Error: ([\s\S]*?)(?:\n\n|\s*$)/m.exec(stderr)?.[1];
  return plain === undefined ? undefined : { message: plain.replace(/^\w+: /, ""), line: null };
}

/** The lines of the warnings on stderr that are in `file`, each with what it says. */
const warned = (stderr: string, file: string) =>
  [
    ...stderr.matchAll(
      /^Warning: File "([^"]*)", line (\d+), .*:\n([\s\S]*?)(?=\n(?:Warning|Error): |\n\n|$(?![\s\S]))/gm,
    ),
  ]
    .filter(([, source = ""]) => source.endsWith(`/${file}`))
    .map(([, source = "", line = "", said = ""]) => ({
      line: Number(line),
      message: squeeze(placed(said.replace(/^\w+: /, ""), source, Number(line))),
    }));

/** The files a program takes in, and those they take in. */
function beside(file: string, seen = new Set<string>()): Set<string> {
  const text = readFileSync(join(tests, file), "utf8");
  for (const [, names = ""] of text.matchAll(/\baccumulate\s+([^.]*(?:\.\w[^.]*)*)\./g))
    for (const name of names.split(",").map((n) => n.replace(/["\s]/g, "")))
      for (const path of [name, `${name}.elpi`, `${name}.mod`])
        if (path !== file && !seen.has(path) && files.has(path)) {
          seen.add(path);
          beside(path, seen);
        }
  return seen;
}

const files = new Set(
  (readdirSync(tests, { recursive: true }) as string[]).filter((f) => /\.(?:elpi|mod)$/.test(f)),
);
const programs = [...files].filter((f) => f.endsWith(".elpi") && !f.includes("/")).sort();

/** Programs whose output depends on more than the program: the time, chance, the system. */
const OTHER = new Set([
  "dt.elpi",
  "dt_bench.elpi",
  "dt_multiparam1.elpi",
  "dt_multiparam2.elpi",
  "map.elpi",
  "map_nooc.elpi",
  "queens.elpi", // it holds a comment that is a query here
  "quotation_unknown.elpi", // the command declares a quotation, for its tests
  "random.elpi",
  "set.elpi",
  "set_ho.elpi",
  "set_nooc.elpi",
  "unix.elpi",
]);

/** Programs that go through a list of their own, not Elpi's, longer than the stack allows. */
const DEEP = new Set(["rev.elpi", "rev14.elpi"]);
const TOO_DEEP = "Error: The program goes deeper than the browser's stack.\n";

/** Programs of ours: the lists are longer than a call for each element would allow. */
const N = 100_000;
const MORE: Record<string, string> = {
  "lists.elpi": `main :- std.iota ${N} L, std.rev L R, std.rev R K, L = K, std.append L R A,
  std.length A N, print N, std.map L (x\\ y\\ y is x + 1) M, std.last M E, print E,
  F = (x\\ [x|L]), F 0 = [_|B], (pi x\\ sigma C\\ C = B, C = [_|_]), L == B,
  std.findall (std.mem L _) S, std.length S T, print T, term_to_string A X, Y is size X, print Y,
  std.fold L {std.int.set.empty} std.int.set.add I, std.int.set.elements I J, J = L, print "set".
`,
  "rules.elpi": `func keep list int, int.
keep L X :- var X, !, declare_constraint (keep L X) [X].
keep [Y|_] X :- print Y X.
constraint keep {
  rule (keep L X) \\ (keep M X) | (L = M) <=> (std.length M N, print N).
}
main :- std.iota ${N} L, keep L X, keep L X, X = 1.
`,
  "closed-in.elpi": `main :- open_string "a" S, close_in S, input_line S L, print L.\n`,
  "closed-stdin.elpi": `main :- close_in std_in, eof std_in, print "end".\n`,
  "closed-out.elpi": `main :- print "a", close_out std_out, print "b".\n`,
};

/** The terms the browser's stack has no room for: a program that meets one ends with that. */
const NESTED = `kind t type.
type z t.
type s t -> t.
pred nest i:int, o:t.
nest 0 z :- !.
nest N (s X) :- M is N - 1, nest M X.
main :- nest 200000 X, print "made", GOAL, print "and on".
`;

/** What the command says as OCaml does, and the package in words. */
const WORDS: Record<string, string> = {
  'Failure("int_of_string")': "A text is no whole number, or the number is too large.",
};

/** Goals for the REPL, on this program. */
const PROGRAM = `kind nat type.
type z nat.
type s nat -> nat.
pred plus o:nat, o:nat, o:nat.
plus z N N.
plus (s M) N (s R) :- plus M N R.
func leq int, int.
leq X Y :- var X, !, declare_constraint (leq X Y) [X].
leq X Y :- X =< Y.
constraint leq {
  rule (leq X A) \\ (leq X B) | (A =< B).
}
pred same o:A, o:A.
same X X.
pred nothing o:int.
`;
const GOALS = [
  "plus X Y (s (s z)).",
  "plus X z z, plus Y Y (s z).",
  "leq X 5, leq X 3, leq Y 2.",
  "leq X 5, leq X 3, (X = 4 ; X = 2).",
  "same X Y.",
  "same F (x\\ y\\ f_ y x).",
  "same X (x\\ y\\ x).",
  "pi x\\ same x X.",
  "pi x\\ same (F x) x.",
  "X = {std.iota 30}.",
  'X = "a string", Y = 1.5, Z = [1, 2], W = pr "a" [].',
  "std.mem [1, 2, 3] X, X > 1.",
  "std.nth 3 [1, 2] X.",
  'std.fatal-error "stop here".',
  'halt "bye" 3.',
  'open_in "nothere" S.',
  'open_string "a line" S, input_line S L, eof S.',
  "X is 1 div 0, Y = X.",
  "X is 100000 * 100000, Y is 4611686018427387903 + 1, Z is -7 div 2, W is -7 mod 2.",
  "X = 3000000000, Y is ~ X, Z is abs Y, X > 2, Y < Z.",
  'X is string_to_int "4611686018427387903", Y is int_to_string (X - 1).',
  "X is truncate 5000000000.5, Y is int_to_real X, Z is max X 3.",
  "X is truncate 10000000000000000000.0, Y is truncate -10000000000000000000.0.",
  "X is floor (1.0 / 0.0), Y is ceil (0.0 / 0.0), Z is truncate 9223372036854774784.0.",
  "X = 9223372036854775807.",
  'X is substring "hello" 1 3, Y is size "é", Z is 1.0 / 3.0.',
  "nothing X.",
  "nobody X.",
  'X = 1, Y is X + "a".',
  "plus X.",
  "plus X Y",
  "true.",
  "fail.",
  "print X, X = 1.",
  'getenv "NO_SUCH_NAME" X.',
  "not (same 1 2).",
  "std.spy (same X 1).",
];

/** The answers a session of the REPL prints. */
function answers(stdout: string) {
  const [, ...found] = stdout.split(/^Success:$/m);
  return found.map((answer) => {
    const [assigned = "", rest = ""] = answer.split(/^Time: .*$/m);
    const values: Record<string, string> = {};
    for (const [, name = "", value = ""] of assigned.matchAll(
      /^ {2}(\S+) = ((?:.*\n(?! {2}\S+ = |\n))*.*)/gm,
    ))
      if (!name.startsWith("%")) values[name] = squeeze(value);
    const constraints = /^Constraints:$([\s\S]*?)^State:$/m.exec(rest)?.[1] ?? "";
    return { values, constraints: squeeze(constraints) };
  });
}

/** What a program that reads all of its input, and then some, prints. */
const READS = `main :- eof std_in, !, print "nothing".
main :- input_line std_in L, print "line" L, input std_in 3 S, print "three" S,
  (eof std_in, print "at the end" ; print "more"), input_line std_in M, print "line" M,
  input_line std_in N, print "line" N, input_line std_in O, print "line" O,
  input std_in 3 P, print "three" P, eof std_in, print "at the end".
`;
const INPUTS = ["", "\n", "one", "one\ntwothree\nfour", "é→λ\nab\n", "a\nbc", "a\nbcd", "a\nbcd\n"];

for (const variant of [0, 1]) {
  const pkg = await startPackage(dir, { variant });
  const of = (name: string) => `${variant === 0 ? "wasm" : "js"}: ${name}`;
  const run = async (
    text: string,
    { files = [], ...params }: { files?: { name: string; text: string }[]; stdin?: string } = {},
  ) => {
    const uri = pkg.open(text, {
      context: { firstLine: 0, codeStart: 0, afterLength: 0, files },
    });
    const request = { output: "run", textDocument: { uri }, trigger: "run" as const, ...params };
    const { status, items } = await pkg.produce(request, { timeoutMs: 120_000 });
    pkg.notify("textDocument/didClose", { textDocument: { uri } });
    return { ok: status === "ok", items: items as Item[] };
  };
  const printed = (items: Item[], stream: string) =>
    items
      .filter((i) => i.kind === "text/x-ansi")
      .map((i) => i.data as { stream: string; text: string })
      .filter((d) => d.stream === stream)
      .map((d) => d.text)
      .join("");
  const errors = (items: Item[]) =>
    items
      .flatMap((i) => (i.kind.includes("diagnostics") ? (i.data as Diagnostic[]) : []))
      .filter((d) => d.severity === 1);

  /** What stopped a program, after what it printed. */
  const thrown = (items: Item[]) =>
    /^Error: ([\s\S]*)$/m.exec(printed(items, "stderr"))?.[1]?.trim() ?? "";

  for (const [file, text] of Object.entries(MORE)) writeFileSync(join(work, file), text);

  // The JavaScript variant is slower: the small programs do for it.
  for (const file of [...programs, ...Object.keys(MORE)]) {
    if (OTHER.has(file)) continue;
    const text = MORE[file] ?? readFileSync(join(tests, file), "utf8");
    if (variant > 0 && text.length > 400 && !MORE[file]) continue;
    const there = command(MORE[file] ? work : tests, ["-test", "-no-config", file], "");
    if (!there) continue;
    const files = [...(MORE[file] ? [] : beside(file))].map((name) => ({
      name,
      text: readFileSync(join(tests, name), "utf8"),
    }));
    const { ok, items } = await run(text, { files });
    if (items.some((i) => String(i.data).startsWith("There is no main"))) {
      expect(of(`${file}: no main`), there.ok, false);
      continue;
    }
    if (DEEP.has(file)) {
      expect(of(file), printed(items, "stderr"), TOO_DEEP);
      continue;
    }
    expect(of(`${file}: its status`), ok, there.ok);
    const [output = ""] = printed(items, "stdout").split("Constraints left:\n");
    expect(of(`${file}: its output`), output, there.stdout);
    const warnings = items
      .flatMap((i) => (i.kind.includes("diagnostics") ? (i.data as Diagnostic[]) : []))
      .filter((d) => d.severity === 2 && !/^\S+, line \d+: /.test(d.message))
      .map((d) => ({ line: d.range.start.line + 1, message: squeeze(d.message) }));
    expect(of(`${file}: its warnings`), warnings, warned(there.stderr, file));
    const wrong = complaint(there.stderr, file);
    if (!wrong) continue;
    // The command's first error is one of the package's, at the same line. Its text ends at a
    // blank line, where another may follow.
    const { message, source = "", line } = wrong;
    const want = squeeze(line ? placed(message, source, line) : message);
    const said = errors(items).map((p) => ({
      message: p.message,
      line: line && p.range.start.line + 1,
    }));
    if (thrown(items)) said.push({ message: thrown(items), line: null });
    if (!said.some((s) => s.line === line && squeeze(s.message).startsWith(want)))
      expect(of(`${file}: its error`), said, { message: want, line });
  }

  // Comparing or printing a term nested that deep has no room, and says so.
  for (const goal of ["nest 200000 Y, X = Y", "term_to_string X _", "print X"]) {
    const { ok, items } = await run(NESTED.replace("GOAL", goal));
    // What was printed of the term before it is there.
    const [first] = printed(items, "stdout").split("\n");
    const went = printed(items, "stdout").includes("and on");
    const said = [ok, first, went, printed(items, "stderr")];
    expect(of(`${goal} of a nested term`), said, [false, "made", false, TOO_DEEP]);
  }

  writeFileSync(join(work, "program.elpi"), PROGRAM);
  for (const goal of GOALS) {
    // The REPL reads the goal in one piece of 512 bytes, and its answers after that.
    const input = !goal.endsWith(".")
      ? goal
      : `${goal}\n${" ".repeat(511 - Buffer.byteLength(goal))}${"y\n".repeat(20)}`;
    const there = command(work, ["-no-config", "program.elpi"], input);
    if (!there) throw new Error(`the REPL takes too long: ${goal}`);
    const wanted = answers(there.stderr);
    const { items } = await run(`${PROGRAM}% ?- ${goal}\n`);
    const table = items.findLast((i) => i.kind.includes("table"))?.data as Table | undefined;
    const yes = items.some((i) => i.kind === "text/plain" && i.data === "true.\n");
    const got = table
      ? table.rows.map((row) => {
          const values = Object.fromEntries(table.columns.map((c, i) => [c, row[i] ?? ""]));
          const { constraints = "", ...rest } = values;
          return { values: rest, constraints: squeeze(constraints) };
        })
      : yes
        ? [{ values: {}, constraints: "" }]
        : [];
    expect(of(goal), got, wanted);
    const wrong = complaint(there.stderr, "(stdin)");
    const said = squeeze(errors(items)[0]?.message ?? thrown(items));
    const want = squeeze(WORDS[wrong?.message ?? ""] ?? wrong?.message ?? "");
    expect(of(`${goal} its error`), want ? said.slice(0, want.length) : said, want);
  }

  writeFileSync(join(work, "reads.elpi"), READS);
  for (const stdin of INPUTS) {
    const there = command(work, ["-test", "-no-config", "reads.elpi"], stdin);
    const { ok, items } = await run(READS, { stdin });
    expect(
      of(`the input ${JSON.stringify(stdin)}`),
      [ok, printed(items, "stdout")],
      [there?.ok, there?.stdout.split("\nSuccess:")[0]],
    );
  }
  await pkg.close();
}

if (failed > 0) {
  console.log(`${failed} of ${compared} failed`);
  process.exit(1);
}
console.log(`${compared} comparisons, all equal`);
