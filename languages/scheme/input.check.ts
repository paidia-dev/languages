/**
 * Checks what a run gets and what it leaves: the reader's input (the `run`
 * output takes `stdin` and `argv`, and the program reads the first with
 * `read-line`, the second from `(command-line)`), an interpreter that no other
 * run has, and lines counted from the reader's first. Run by the `scheme-input`
 * check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/scheme/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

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

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
