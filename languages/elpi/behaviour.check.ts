/**
 * Checks what two playgrounds on one page do to each other, what the page adds to the code, and
 * what the editor's side answers. Run by the `elpi-behaviour` check, under Node.js in the world
 * the sandbox frame gives a worker, in both variants:
 *
 *   node languages/elpi/behaviour.check.ts <package-dir>
 *
 * - Runs of two documents at the same time each give their own answer; so does a run after one
 *   that was stopped, one without end, and one that filled the stack.
 * - The answers found before a run is stopped are shown.
 * - What the package says itself is said when it is so, and only then.
 * - The files beside the code are taken in and read, by their own document's run only.
 * - The arguments and the input reach the program; hidden lines are not counted and not asked.
 * - What only an operating system gives ends in a message that says so.
 * - The editor's side hovers, completes, finds definitions, and outlives a text that stops it.
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

interface Diagnostic {
  range: { start: { line: number; character: number } };
  severity?: number;
  message: string;
}
interface Item {
  kind: string;
  data: unknown;
  id?: string;
}
interface File {
  name: string;
  text: string;
}

/** A program whose answers and output name the document they are of. */
const lists = (name: string, n: number) => `kind item type.
type ${name} item.
pred some i:int, o:list item.
some _ [].
some N [${name}|L] :- N > 1, M is N - 1, some M L.
main :- print "main of ${name}".
% ?- some ${n} L.
`;
const answered = (name: string, n: number) =>
  Array.from({ length: n }, (_, i) => [`[${Array(i).fill(name).join(", ")}]`]);

const ENDLESS = `pred p i:int.
p X :- Y is X + 1, p Y.
% ?- X = 1 ; X = 2 ; p 0.
`;
const DEEP = `kind nat type.
type z nat.
type s nat -> nat.
pred deep i:int, o:nat.
deep 0 z :- !.
deep N (s X) :- M is N - 1, deep M X.
% ?- deep 200000 X.
`;

let failed = 0;
function expect(name: string, ok: boolean, got: unknown) {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: got ${JSON.stringify(got)?.slice(0, 2000)}`);
  }
}
/** Ways to end: the program, the status, and what is said besides its answers and their cells. */
const COUNT = "pred num i:int, o:int.\nnum N N.\nnum N X :- N > 1, M is N - 1, num M X.\n";
const WAIT = "func wait int.\nwait X :- var X, !, declare_constraint (wait X) [X].\nwait _.\n";
const NOTHING = "There is no main and no query to run. A query is a comment: % ?- goal.\n";
const ENDS: [name: string, text: string, status: string, said: string[], rows?: string[][]][] = [
  ["an empty text", "\n", "ok", [NOTHING]],
  ["a hidden query only", "% ?- true.\nkind t type.\n", "ok", [NOTHING]],
  ["a query that holds", "\n% ?- true.\n", "ok", ["true.\n"]],
  ["one that does not", "\n% ?- fail.\n", "ok", ["false.\n"]],
  ["99 answers", `${COUNT}% ?- num 99 _.\n`, "ok", ["true.\n"]],
  [
    "100 answers",
    `${COUNT}% ?- num 100 _.\n`,
    "ok",
    ["true.\n", "The first 100 answers: there may be more.\n"],
  ],
  [
    "answers before an error",
    "\n% ?- X = 1 ; X is 1 div 0.\n",
    "error",
    ["stderr Error: Division_by_zero\n"],
    [["1"]],
  ],
  ["an error in a query", "\n% ?- nobody X.\n% ?- true.\n", "error", ["error", "true.\n"]],
  ["a main that fails", "\nmain :- fail.\n", "error", ["stderr Failure: main has no solution.\n"]],
  [
    "a main that leaves constraints",
    `${WAIT}main :- wait _.\n`,
    "ok",
    ["stdout Constraints left:\nwait X0  /* suspended on X0 */\n"],
  ],
  [
    "constraints of a later answer",
    `${WAIT}% ?- X = 1 ; wait X.\n`,
    "ok",
    [],
    [
      ["1", ""],
      ["X0", "wait X0  /* suspended on X0 */"],
    ],
  ],
  [
    "an error of the program's own",
    '\n% ?- std.fatal-error "out of memory".\n',
    "error",
    ["stderr Error: out of memory\n"],
  ],
  [
    "an error after a line that is open",
    '\nmain :- output std_err "open", std.fatal-error "stop".\n',
    "error",
    ["stderr open", "stderr Error: stop\n"],
  ],
  ["halt in a query", "\n% ?- halt.\n% ?- true.\n", "ok", ["halt ended the run.\n"]],
  ["halt in main", "\nmain :- halt.\n% ?- true.\n", "ok", ["halt ended the run.\n"]],
  ["halt with a message", '\n% ?- halt "stop".\n', "error", ["stderr Error: stop\n"]],
  ["a warning", "pred p o:int.\np X :- Y = 1, X = 2.\n% ?- p 2.\n", "ok", ["warning", "true.\n"]],
];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

for (const variant of [0, 1]) {
  const pkg = await startPackage(dir, { variant });
  const of = (text: string) => `${variant === 0 ? "wasm" : "js"}: ${text}`;

  const stream = (items: Item[], name: string) =>
    items
      .flatMap((i) =>
        i.kind === "text/x-ansi" ? [i.data as { stream: string; text: string }] : [],
      )
      .filter((d) => d.stream === name)
      .map((d) => d.text)
      .join("");
  const tables = (items: Item[]) =>
    items.flatMap((i) => (i.kind.includes("table") ? [i.data as { rows: string[][] }] : []));
  const problems = (items: Item[]) =>
    items.flatMap((i) => (i.kind.includes("diagnostics") ? (i.data as Diagnostic[]) : []));
  const run = async (
    text: string,
    {
      files = [],
      firstLine = 0,
      ...params
    }: { files?: File[]; firstLine?: number } & Record<string, unknown> = {},
    options: Parameters<typeof pkg.produce>[1] = {},
  ) => {
    const uri = pkg.open(text, {
      context: { firstLine: 0, codeStart: 0, afterLength: 0, files },
    });
    const textDocument = { uri, text, firstLine };
    const request = { output: "run", textDocument, trigger: "run" as const, ...params };
    const { status, items } = await pkg.produce(request, { timeoutMs: 20_000, ...options });
    return { status, items: items as Item[] };
  };
  /** Whether a run of \`lists\` shows its own answers and nothing else. */
  const own = async (name: string, n: number) => {
    const { status, items } = await run(lists(name, n));
    const ok =
      status === "ok" &&
      same(tables(items).at(-1)?.rows, answered(name, n)) &&
      stream(items, "stdout") === `main of ${name}\n`;
    return { ok, items };
  };

  const both = await Promise.all([own("one", 20), own("two", 30), own("three", 10)]);
  expect(
    of("three documents at once"),
    both.every((a) => a.ok),
    both,
  );

  for (const [name, text, status, said, rows] of ENDS) {
    const got = await run(text, { firstLine: 1 });
    // A table or `true.` may be sent again with the answers found since.
    const last = got.items.filter(
      (item, i) => item.id === undefined || !got.items.slice(i + 1).some((j) => j.id === item.id),
    );
    const words = last.flatMap(({ kind, data }) => {
      if (kind === "text/plain") return [data];
      if (kind === "text/x-ansi") {
        const { stream, text } = data as { stream: string; text: string };
        return [`${stream} ${text}`];
      }
      if (!kind.includes("diagnostics")) return [];
      return (data as Diagnostic[]).map((d) => (d.severity === 2 ? "warning" : "error"));
    });
    const table = tables(got.items).at(-1)?.rows;
    expect(of(name), same([got.status, words, table], [status, said, rows]), [got, words, table]);
  }

  // Stop, in the middle of a search that has no end. The host starts the worker again, after the
  // time the output has.
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 3000);
  let shown: Item[] = [];
  const ended = await run(
    ENDLESS,
    {},
    {
      timeoutMs: 8000,
      signal: stop.signal,
      onItems: (items) => (shown = [...shown, ...(items as Item[])]),
    },
  ).then(
    () => "ended",
    () => "stopped",
  );
  expect(of("a run is stopped"), ended === "stopped", ended);
  expect(
    of("its answers so far are there"),
    (tables(shown).at(-1)?.rows[0] ?? [])[0] === "1",
    shown,
  );
  const after = await Promise.all([own("one", 5), own("two", 6)]);
  expect(
    of("two runs after it"),
    after.every((a) => a.ok),
    after,
  );

  const deep = await run(DEEP);
  expect(
    of("a term deeper than the stack"),
    deep.status === "error" &&
      stream(deep.items, "stderr") === "Error: The program goes deeper than the browser's stack.\n",
    deep,
  );
  const next = await own("one", 7);
  expect(of("a run after it"), next.ok, next);

  // Files of the page.
  const files = [
    { name: "lib.elpi", text: "pred from-lib o:int.\nfrom-lib 1.\nfrom-lib 2.\n" },
    { name: "data.txt", text: "one line\nañother" },
  ];
  const uses = `accumulate lib.
main :- open_in "data.txt" S, input_line S A, input_line S B, print A B.
% ?- from-lib X.
`;
  const there = await run(uses, { files });
  expect(
    of("files beside the code"),
    there.status === "ok" &&
      stream(there.items, "stdout") === "one line añother\n" &&
      same(tables(there.items).at(-1)?.rows, [["1"], ["2"]]),
    there,
  );
  const [missing] = problems((await run(uses)).items);
  expect(
    of("a file that is not there"),
    missing?.message === "There is no file lib.elpi beside the code." &&
      missing.range.start.line === 0,
    missing,
  );
  const faulty = [{ name: "lib.elpi", text: '\npred p o:int.\np "a".\n' }];
  const wrong = problems((await run("accumulate lib.\n", { files: faulty })).items);
  expect(
    of("an error in a file is at what takes it in"),
    wrong[0]?.range.start.line === 0 && wrong[0].message.startsWith("lib.elpi, line 3: literal"),
    wrong,
  );

  const input = "pred main i:list string.\nmain L :- print L, input_line std_in X, print X.\n";
  const read = await run(input, { argv: ["a b", 'c"\\'], stdin: "first\nsecond\n" });
  expect(of("arguments and input"), stream(read.items, "stdout") === '[a b, c"\\]\nfirst\n', read);

  // Hidden lines.
  const hidden = "pred hidden o:int.\nhidden 1.\n% ?- hidden X.\n";
  const seen = await run(`${hidden}% ?- hidden Y, Y = 1.\n`, { firstLine: 3 });
  expect(
    of("hidden queries are not asked"),
    tables(seen.items).length === 1 &&
      seen.items.filter((i) => i.kind.includes("code")).length === 1,
    seen,
  );

  for (const [goal, message] of [
    ['system "ls" X.', /^Error: The program asks for something of the operating system/],
    ['unix.process.open "ls" [] [] P X.', /^Error: The program asks for something/],
    ['open_out "f" S.', /^Error: f: A program cannot write files here/],
    ['open_in "lib.elpi" S.', /^Error: lib.elpi: No such file or directory/],
  ] as const) {
    const { status, items } = await run(`% ?- ${goal}\n`);
    const said = stream(items, "stderr");
    expect(of(goal), status === "error" && message.test(said), said);
  }

  // The editor's side.
  const text = `% Doubles a number.
pred twice i:int, o:int.
twice X Y :- Y is X * 2.
main :- twice 3 X, std.map [X] twice Z, print Z.
`;
  const uri = pkg.open(text);
  const at = (line: number, character: number) => ({
    textDocument: { uri },
    position: { line, character },
  });
  expect(of("a program without a problem"), (await pkg.diagnostics(uri)).length === 0, "");
  const hover = JSON.stringify(await pkg.request("textDocument/hover", at(3, 10)));
  expect(of("hover"), hover.includes("twice") && hover.includes("```elpi\\n"), hover);
  const definition = (await pkg.request("textDocument/definition", at(3, 10))) as {
    uri: string;
    range: { start: { line: number } };
  }[];
  expect(
    of("definition"),
    definition.length > 0 && definition.every((d) => d.uri === uri && d.range.start.line <= 2),
    definition,
  );
  const completion = (await pkg.request("textDocument/completion", at(3, 10))) as {
    items: { label: string }[];
  };
  const labels = new Set((completion.items ?? completion).map((i) => i.label));
  expect(
    of("completion"),
    ["twice", "std.map", "print", "X", "pred"].every((l) => labels.has(l)),
    [...labels].slice(0, 20),
  );
  const [unknown] = await pkg.diagnostics(pkg.open('accumulate lib.\nmain :- from-lib "a".\n'));
  expect(
    of("a file the editor's side has not"),
    unknown?.severity === 3 && unknown.message.startsWith("lib.elpi is read when"),
    unknown,
  );
  const unread = await pkg.diagnostics(
    pkg.open('accumulate lib.\npred p o:int.\np "a".\nmain :- from-lib X, p X\n'),
  );
  expect(
    of("without it, only the syntax"),
    same(
      unread.map((d) => [d.severity, d.range.start.line]),
      [
        [3, 0],
        [1, 4],
      ],
    ),
    unread,
  );
  const nested = `kind t type.\ntype z t.\ntype s t -> t.\nmain :- X = ${"s (".repeat(50_000)}z${")".repeat(50_000)}.\n`;
  const long = `main :- X = [${"1, ".repeat(50_000)}1].\n`;
  for (const [name, text] of [
    ["a text deeper than the stack", nested],
    ["a list longer than the stack", long],
  ] as const) {
    const said = await pkg.diagnostics(pkg.open(text));
    const [stopped] = said;
    expect(
      of(name),
      said.length === 1 &&
        stopped?.severity === 3 &&
        stopped.message.startsWith("Elpi's language server stopped at this program"),
      said,
    );
  }
  const typed = await pkg.diagnostics(pkg.open('pred p o:int.\n\np "a".\n'));
  expect(
    of("a document after it"),
    typed.length === 1 &&
      typed[0]?.range.start.line === 2 &&
      typed[0].message.startsWith('literal "a"'),
    typed,
  );

  await pkg.close();
}

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
