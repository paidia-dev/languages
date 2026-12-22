/**
 * Checks the reader's input: the `run` output takes `stdin` and `argv`; the program reads the first
 * with `read-line` and the other functions of streams, and finds the second in
 * `ext:*unprocessed-ecl-command-args*`, after its own name. Run by the `common-lisp-input` check,
 * under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/common-lisp/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });
/** The same on a page that can ask the reader while a program runs: these are the reader's lines. */
const start = () =>
  startPackage(dir, {
    roles: ["outputs"],
    variant: 0,
    features: { input: ["typed λ", "(a b) y"] },
  });

let failed = 0;
async function expect(
  name: string,
  text: string,
  input: { stdin?: string; argv?: string[] },
  want: string,
  wantStatus = "ok",
  on: typeof pkg = pkg,
) {
  const uri = on.open(text, { uri: `playground:///check/${encodeURIComponent(name)}.lisp` });
  const { items, status } = await on.produce(
    { output: "run", textDocument: { uri }, trigger: "run", ...input },
    { timeoutMs: 60_000 },
  );
  const printed = items
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => (i.data as { text: string }).text)
    .join("");
  if (status === wantStatus && printed === want) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(
      `FAIL ${name}: ${status} ${JSON.stringify(printed)}, wanted ${JSON.stringify(want)}`,
    );
  }
}

const lines = "(write (loop for line = (read-line *standard-input* nil) while line collect line))";
await expect(
  "the input is read to its end, a line at a time",
  lines,
  { stdin: 'λ one\n\n"q" \\x\n' },
  '("λ one" "" "\\"q\\" \\\\x")',
);
await expect(
  "a last line without its end is a line",
  lines,
  { stdin: "one\ntwo" },
  '("one" "two")',
);
await expect(
  "the other functions read it too",
  "(write (list (read) (read-char) (peek-char t) (read-from-string (read-line)) (listen)))",
  { stdin: "(a 1/2)\n  :key\n" },
  "((A 1/2) #\\  #\\: :KEY NIL)",
);
await expect(
  "with no input there is the end of it, and no argument",
  "(write (list (read-line *standard-input* nil :end) (read *standard-input* nil :end) ext:*unprocessed-ecl-command-args*))",
  {},
  '(:END :END ("main.lisp"))',
);
await expect(
  "a program that does not expect the end is told of it",
  '(princ "Name? ")\n(read-line)\n',
  {},
  "Name? main.lisp:2: END-OF-FILE: The program read past the end of its input\n",
  "error",
);
await expect(
  "arguments come whole",
  "(setf *print-pretty* nil)\n(write (rest ext:*unprocessed-ecl-command-args*))\n(write (ext:command-args))",
  { argv: ["two words", 'q"x\\', "λ", ""] },
  '("two words" "q\\"x\\\\" "λ" "")("ecl" "--shell" "main.lisp" "two words" "q\\"x\\\\" "λ" "")',
);

const asks = async (name: string, text: string, stdin: string | undefined, want: string) => {
  const asking = await start();
  await expect(name, text, stdin === undefined ? {} : { stdin }, want, "ok", asking);
  await asking.close();
};
await asks(
  "without a text the reader is asked for each line, until there is none",
  lines,
  undefined,
  '("typed λ" "(a b) y")',
);
await asks("so it is with an empty one", lines, "", '("typed λ" "(a b) y")');
await asks("a page's text is all there is", lines, "page\n", '("page")');
await asks(
  "every function that reads asks, and one that only looks does not",
  '(setf *print-pretty* nil)\n(write (list (listen) (read-char-no-hang) (read-char) (peek-char) (listen) (read-line) (read) (y-or-n-p "Sure?") (read-line nil nil)))',
  undefined,
  'Sure?  (Y or N) (NIL NIL #\\t #\\y T "yped λ" (A B) T NIL)',
);
{
  const shown: string[] = [];
  const asking = await start();
  const uri = asking.open('(princ "Name? ")\n(read-line)\n(princ "Hello")');
  await asking.produce(
    { output: "run", textDocument: { uri }, trigger: "run" },
    {
      timeoutMs: 60_000,
      onItems: (items) =>
        shown.push(items.map((i) => (i.data as { text?: string }).text ?? i.data).join("")),
    },
  );
  await asking.close();
  if (shown[0] === "Name? ")
    console.log("ok   the question is shown before the answer is asked for");
  else {
    failed++;
    console.log(`FAIL the question is shown first: ${JSON.stringify(shown)}`);
  }
}

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
