/**
 * Checks what a run and a proof say beside the answers (a cyclic term, a term as a tree, a stack overflow,
 * `halt`, a file that is not there),
 * and that the reader's input reaches a Prolog program: the `run` output
 * takes `stdin` and `argv`, and the program reads the first with `read/1`,
 * the second from the flag `argv`. Run by the `prolog-input`
 * check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/prolog/input.check.ts <package-dir>
 */
import { itemsToText, startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** What `text` prints on stdout, run with the reader's input. */
async function stdout(text: string, input: { stdin?: string; argv?: string[] }) {
  const uri = pkg.open(text, { uri: "playground:///check/input.pl" });
  const result = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run", ...input },
    { timeoutMs: 60_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const printed = result.items
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => (i.data as { stream: string; text: string }).text)
    .join("");
  return { status: result.status, printed };
}

let failed = 0;
async function expect(
  name: string,
  run: () => Promise<{ status: string; printed: string }>,
  want: string,
) {
  const { status, printed } = await run();
  if (status === "ok" && printed === want) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(
      `FAIL ${name}: ${status} ${JSON.stringify(printed)}, wanted ${JSON.stringify(want)}`,
    );
  }
}

await expect(
  "a stdin term and arguments reach the program",
  () =>
    stdout(":- read(T), write(got(T)), nl.\n:- current_prolog_flag(argv, A), write(A), nl.\n", {
      stdin: "foo(bar).\nrest.\n",
      argv: ["two words", "it's"],
    }),
  "got(foo(bar))\n[swipl,two words,it's]\n",
);
await expect(
  "read_line_to_string reads the input a line at a time",
  () =>
    stdout(
      [
        ":- use_module(library(readutil)).",
        ":- read_line_to_string(user_input, A), read_line_to_string(user_input, B),",
        "   read_line_to_string(user_input, C), write([A, B, C]), nl.",
        "",
      ].join("\n"),
      { stdin: "a\nb\n" },
    ),
  "[a,b,end_of_file]\n",
);
await expect(
  "with no input the program reads the end of the input",
  () => stdout(":- read(T), write(T), nl.\n", {}),
  "The program runs without input.\nend_of_file\n",
);

/** All that an output shows of `text`, as text. */
async function shown(output: string, text: string, trigger: "run" | "demand") {
  const uri = pkg.open(text, { uri: "playground:///check/shown.pl" });
  const result = await pkg.produce(
    { output, textDocument: { uri }, trigger },
    { timeoutMs: 60_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  return { status: result.status, printed: itemsToText(result.items) };
}

await expect(
  "a term that contains itself is written once",
  () =>
    shown(
      "run",
      "?- X = f(X).\n?- L = [a|L], Y = g(Z, Z).\nl(f(L)) :- L = [b|L].\n?- l(X).\n",
      "run",
    ),
  "?- X = f(X).\nX\nf(X)\n?- L = [a|L], Y = g(Z, Z).\nL\tY\n[a|L]\tg(Z, Z)\n?- l(X).\nX\tconstraints\nf(_S1)\t_S1=[b|_S1]\n",
);
await expect(
  "a term with arguments is drawn where the program asks for it, and any other value is in the table",
  () =>
    shown(
      "run",
      [
        ":- use_rendering(svgtree, [list(false)]).",
        ":- use_rendering(chess).",
        "?- member(X, [a, 'B'(\"c d\", Y, [1])]), N = 2.",
        "",
      ].join("\n"),
      "run",
    ),
  "?- member(X, [a, 'B'(\"c d\", Y, [1])]), N = 2.\nX\tN\na\t2\nN\n2\nX = 'B'(\"c d\", Y, [1])\n",
);
await expect(
  "halt ends the run, and a line says so",
  () => shown("run", "?- halt.\n?- true.\n", "run"),
  "?- halt.\nhalt ended the run.\n",
);
await expect(
  "a proof has the goals as they are written, not as a library compiles them",
  () =>
    shown(
      "proof",
      ":- use_module(library(clpfd)).\nnext(X, Y) :- X #= Y + 1.\n?- next(X, 2).\n",
      "demand",
    ),
  "?- next(X, 2).\n  next(3, 2)\n    3#=2+1\n",
);
await expect(
  "a proof names a term that contains itself",
  () => shown("proof", "?- X = f(X).\n", "demand"),
  "?- X=f(X).\n  _S1=_S1, _S1=f(_S1)\n",
);
for (const [start, text] of [
  ["a query", "p(X) :- p(s(X)).\n?- p(0).\n"],
  ["initialization", ":- initialization(main).\nmain :- p(0).\np(X) :- p(s(X)).\n"],
] as const) {
  const { printed } = await shown("run", text, "run");
  const name = `the trace of a full stack ends at the reader's goal, started by ${start}`;
  const ok =
    printed.includes("user:p(") && !/pg_playground|inference_limit|init_goal|catch/.test(printed);
  if (!ok) failed++;
  console.log(ok ? `ok   ${name}` : `FAIL ${name}: ${printed}`);
}

for (const [text, said] of [
  [":- consult('helper.pl').\n", "source_sink `'helper.pl'' does not exist"],
  [":- use_module(helper).\n", "source_sink `helper' does not exist"],
  [":- include('helper.pl').\n", "source_sink `'helper.pl'' does not exist"],
  ["?- X := 1 + 1.\n", "calls no JavaScript with :="],
] as const) {
  const { status, printed } = await shown("run", text, "run");
  const name = `of what is not here SWI-Prolog's own words, or ours: ${text.trim()}`;
  const ok = status === "error" && printed.includes(said) && !printed.includes("window");
  if (!ok) failed++;
  console.log(ok ? `ok   ${name}` : `FAIL ${name}: ${printed}`);
}

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
