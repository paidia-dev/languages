/**
 * Checks what a run gets and what it leaves: the reader's input (the `run`
 * output takes `stdin` and `argv`, and the program reads the first with
 * `read-line`, the second from `(command-line)`), an interpreter that no other
 * run has, lines counted from the reader's first, continuations, places of errors,
 * what is imported, output that is seen before the program ends, and what the editor says of an
 * import that is missing. Run by the `scheme-input` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/scheme/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";
import { lateLines } from "../late-lines.check.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

let opened = 0;

/** What `text` prints, run with the reader's input. */
async function stdout(
  text: string,
  { firstLine = 0, ...input }: { stdin?: string; argv?: string[]; firstLine?: number } = {},
) {
  const uri = pkg.open(text, { uri: `playground:///check/input-${++opened}.scm` });
  const result = await pkg.produce(
    { output: "run", textDocument: { uri, text, firstLine }, trigger: "run", ...input },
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
  wantStatus = "ok",
) {
  const { status, printed } = await run();
  if (status === wantStatus && printed === want) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(
      `FAIL ${name}: ${status} ${JSON.stringify(printed)}, wanted ${JSON.stringify(want)}`,
    );
  }
}

await expect(
  "a stdin line and an argument reach the program",
  () =>
    stdout("(define name (read-line))\n(write (list name (cdr (command-line))))\n", {
      stdin: "Ada\nrest\n",
      argv: ["two words", 'q"x'],
    }),
  '("Ada" ("two words" "q\\"x"))',
);
await expect(
  "the input is read to its end, a line at a time",
  () =>
    stdout(
      [
        "(define (lines acc)",
        "  (let ((l (read-line)))",
        "    (if (eof-object? l) (reverse acc) (lines (cons l acc)))))",
        "(write (lines '()))",
        "",
      ].join("\n"),
      { stdin: "a\nb\n" },
    ),
  '("a" "b")',
);
await expect(
  "with no input the program sees the end of the input and the program's name only",
  () => stdout("(write (list (eof-object? (read-line)) (command-line)))\n", {}),
  '(#t ("main.scm"))',
);
// The first uses the interpreter that is ready, so the others wait for the next one together.
await expect(
  "runs at the same time do not share an interpreter",
  async () => {
    const [, , ...others] = await Promise.all([
      stdout("(display 0)\n"),
      stdout("(set! car cdr)\n"),
      stdout("(display (car (list 1 2)))\n"),
      stdout("(display (car (list 1 2)))\n"),
    ]);
    return { status: "ok", printed: others.map((o) => o.printed).join(" ") };
  },
  "1 1",
);
await expect(
  "a place counts from the reader's first line",
  () => stdout("(define a 1)\n(define b 2)\na\n(car b)\n", { firstLine: 2 }),
  "=> 1\nError (line 2): car: not a pair: 2\n",
  "error",
);
await expect(
  "a place in the hidden lines says so",
  () => stdout("(define a 1)\n(car a)\na\n", { firstLine: 2 }),
  "Error (line 2 of the setup): car: not a pair: 1\n",
  "error",
);
await expect(
  "a value of the hidden lines is not shown, what they print is",
  () => stdout("(* 2 21)\n(display 1)\n(newline)\n(* 2 4)\n", { firstLine: 3 }),
  "1\n=> 8\n",
);
await expect(
  "a value starts on a line of its own, after what the program printed",
  () => stdout('(display "a")\n(display "b")\n(+ 1 2)\n(+ 3 4)\n'),
  "ab\n=> 3\n=> 7\n",
);
await expect(
  "a name of a library that is not imported says which",
  () => stdout("(run 1 (q) (== q 1))\n"),
  "Error (line 1): undefined variable: q. (import (faster-minikanren)) defines run\n",
  "error",
);

await expect(
  "a continuation of an earlier form is resumed, as Chibi does it in a file",
  () =>
    stdout(
      [
        "(define again #f)",
        "(define count 0)",
        "(display (call/cc (lambda (k) (set! again k) 1)))",
        "(set! count (+ count 1))",
        "(if (< count 3) (again (+ count 1)))",
        '(display "done")',
      ].join("\n"),
    ),
  "12done",
);
await expect(
  "an error names the procedure, its line, and the calls that led there",
  () => stdout("(define (b x)\n  (car x))\n(define (a y)\n  (+ 1 (b y)))\n\n(+ 1\n   (a 5))\n"),
  "Error in b (line 2): car: not a pair: 5\n  called from a, line 4\n  called from line 6\n",
  "error",
);
await expect(
  "the arguments' library is imported in silence",
  () => stdout("(import (scheme base) (scheme process-context))\n(car (command-line))\n"),
  '=> "main.scm"\n',
);
await expect(
  "a program that begins with an import has what it imports",
  () => stdout("(import (scheme base))\n(display 1)\n"),
  "Error (line 2): undefined variable: display. (import (scheme write)) defines display\n",
  "error",
);
/** Forms that need `(scheme base)`, after an import that is not it: Chibi's error, and the name. */
const WITHOUT_BASE = [
  ["(write '())", "empty application in source: ()", "quote"],
  ["(write 'a)", "undefined variable: a", "quote"],
  ["(write '(1 2))", "non procedure application: 1", "quote"],
  ["(define f (lambda () 1))", "empty application in source: ()", "define"],
] as const;
for (const [form, error, name] of WITHOUT_BASE)
  await expect(
    `and ${form} says that \`${name}\` is not`,
    () => stdout(`(import (scheme write))\n${form}\n`),
    `Error (line 2): ${error}. (import (scheme base)) defines ${name}\n`,
    "error",
  );
await expect(
  "a name left out of an import of its library too",
  () => stdout("(import (only (scheme base) +))\n(+ 1 (- 3 1))\n"),
  "Error (line 2): undefined variable: -. (import (scheme base)) defines -\n",
  "error",
);
await expect(
  "each of several values is shown",
  () => stdout("(values 1 'b)\n(values)\n"),
  "=> 1\n=> b\n",
);
for (const [what, item] of [
  ["large objects", "(make-vector 1000 0)"],
  ["a list alone", "1"],
  ["a list of strings", "(make-string 10 #\\a)"],
] as const)
  await expect(
    `a heap full of ${what} says so within the time limit, and the next run works`,
    async () => {
      const began = performance.now();
      const full = await stdout(`(define (f l) (f (cons ${item} l)))\n(f '())\n`);
      const late = performance.now() - began > 20_000 ? "late: " : "";
      const next = await stdout("1\n");
      return { status: full.status, printed: late + full.printed + next.printed };
    },
    "Error (line 2): out of memory: the program needs more than there is\n=> 1\n",
    "error",
  );
await expect(
  "what a program without an end has printed is seen",
  async () => ({
    status: "ok",
    printed: await lateLines(
      pkg,
      [
        "(define (count n) (if (> n 0) (count (- n 1))))",
        "(do ((i 0 (+ i 1))) ((= i 600)) (write i) (newline))",
        "(count 3000000)",
        '(define (forever) (display "step\\n") (display "loss\\n") (let loop () (loop)))',
        "(forever)",
      ].join("\n"),
      601,
    ),
  }),
  "step loss",
);

await pkg.close();

const editor = await startPackage(dir, { roles: ["lsp"], variant: 0 });
async function marked(name: string, text: string, want: string[]) {
  await expect(
    `the editor: ${name}`,
    async () => {
      const uri = editor.open(text, { uri: `playground:///check/editor-${++opened}.scm` });
      const found = await editor.diagnostics(uri, { timeoutMs: 60_000 });
      const at = found.map(
        ({ range: { start }, message }) => `${start.line + 1}:${start.character + 1} ${message}`,
      );
      return { status: "ok", printed: at.join("\n") };
    },
    want.join("\n"),
  );
}
const NOWHERE = "is used but defined nowhere. (import (scheme base)) defines";
await marked(
  "a quote without its library",
  "(import (scheme write))\n(write 'a)\n(write '(1 2))\n",
  [`2:8 quote ${NOWHERE} quote`, `3:8 quote ${NOWHERE} quote`],
);
await marked("a definition without it", "(import (scheme write))\n(define f (lambda () 1))\n", [
  "2:1 empty application in source: (). (import (scheme base)) defines define",
]);
// What a record type extends is evaluated.
await marked(
  "a form that ends the interpreter",
  "(define-record-type (a (exit 1)) (mk x) a? (x ax))\n(bar)\n",
  [],
);
await marked("and the next document is checked", "(foo)\n", [
  "1:2 foo is used but defined nowhere",
]);
await editor.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
