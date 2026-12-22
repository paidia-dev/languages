/**
 * Checks of the built package that the conformance kit does not make: which values are shown, an
 * error's place and calls, hidden lines, a full stack and a full memory, runs apart from each other
 * and after a Stop, the expansion and the bytecode, and an editor that runs nothing of the
 * document. Run by the `common-lisp-behaviour` check, under Node.js in the world the sandbox frame
 * gives a worker:
 *
 *   node languages/common-lisp/behaviour.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["lsp", "outputs"], variant: 0 });

let opened = 0;
interface Given {
  output?: string;
  setup?: string;
  firstLine?: number;
  /** The cursor, for an output that needs one. */
  at?: [line: number, character: number];
}

/** The status of a run and its items, each stream or kind before its text. */
async function run(text: string, { output = "run", setup, firstLine, at }: Given = {}) {
  const uri = pkg.open(text, { uri: `playground:///run/${opened++}.lisp` });
  const [line = 0, character = 0] = at ?? [];
  const result = await pkg.produce(
    {
      output,
      textDocument: { uri },
      trigger: output === "run" ? "run" : "demand",
      ...(at ? { range: { start: { line, character }, end: { line, character } } } : {}),
      ...(firstLine === undefined ? {} : { firstLine }),
      ...(setup ? { context: [{ name: "setup", role: "setup" as const, text: setup }] } : {}),
    },
    { timeoutMs: 120_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const shown = [result.status as string];
  let last: string | undefined;
  for (const { kind, data } of result.items) {
    if (kind !== "text/x-ansi") {
      const { text } = data as { text?: string };
      shown.push(typeof data === "string" ? data.trimEnd() : (text ?? JSON.stringify(data)));
      last = undefined;
      continue;
    }
    // What a stream gets may come in pieces.
    const { stream, text } = data as { stream: string; text: string };
    if (stream === last) shown.push(`${shown.pop()}${text}`);
    else shown.push(`${stream} ${text}`);
    last = stream;
  }
  return shown.join("\n");
}

/** What the editor marks: each problem's severity, place and message. */
async function marks(text: string) {
  const uri = pkg.open(text, { uri: `playground:///check/${opened++}.lisp` });
  const found = await pkg.diagnostics(uri);
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  return found
    .map(
      ({ message, range, severity }) =>
        `${severity} ${range.start.line + 1}:${range.start.character + 1} ${message}`,
    )
    .join("\n");
}

let failed = 0;
function expect(name: string, got: string, want: string | RegExp) {
  if (typeof want === "string" ? got === want : want.test(got)) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}:\n${got}\n--- wanted\n${want}`);
  }
}

// Values.
expect(
  "a form shows its values, if they say something",
  await run(
    [
      "(defun f (x) x)",
      "(defvar *x* 1)",
      "(setf *x* 2)",
      "(f 3)",
      "(floor 7 2)",
      "(values)",
      '(format nil "a~%b")',
      '(list "a" #\\b \'c :d 1/2 1.5 1d0)',
      "nil",
      '(format t "printed~%")',
      '(print "x")',
      "'(a . b) ; the last",
    ].join("\n"),
  ),
  'ok\n=> 3\n=> 3\n=> 1\n=> "a\nb"\n=> ("a" #\\b C :D 1/2 1.5 1.0d0)\n=> NIL\nstdout printed\n\n"x" \n=> (A . B)',
);
expect(
  "a circular list shows its start",
  await run("(let ((l (list 1))) (setf (cdr l) l) l)"),
  /^ok\n=> \((1\s+)+\.\.\.\)$/,
);
expect(
  "what is printed comes in its order, on its stream",
  await run('(princ 1)\n(princ 2 *error-output*)\n(princ 3)\n(warn "careful")\n'),
  /^ok\nstdout 1\nstderr 2\nstdout 3\nstderr .*[Ww]arning.*careful/s,
);

expect(
  "a long program with letters of every width is read whole",
  await run(
    `${"; λ, 日本, 🙂 and more\n".repeat(2000)}(list (length "λ日🙂") (char-code (char "🙂" 0)))`,
  ),
  "ok\n=> (3 128578)",
);

// Errors.
expect(
  "an error has its place, its type and the program's calls",
  await run("(defun half (x)\n  (/ x y))\n\n(defun g (x) (list (half x)))\n(g 1)\n(print 1)\n"),
  'error\nstderr main.lisp:5: UNBOUND-VARIABLE: The variable Y is unbound.\n  in HALF (main.lisp:1)\n  in G (main.lisp:4)\n\n[{"range":{"start":{"line":4,"character":0},"end":{"line":4,"character":5}},"severity":1,"source":"common-lisp","message":"The variable Y is unbound."}]',
);
expect(
  "the program's own error says its text",
  await run('(error "No ~a today" "bread")'),
  /^error\nstderr main\.lisp:1: No bread today\n/,
);
expect(
  "lines count from the reader's first, and a hidden line is named as one",
  await run('(defun half (x)\n  (/ x "2"))\n(* 2 21)\n(* 2 4)\n(half 1)', { firstLine: 3 }),
  /^error\n=> 8\nstderr main\.lisp:2: SIMPLE-TYPE-ERROR: .*\n.*\n.*NUMBER\n {2}in HALF \(setup\.lisp:1\)\n\n\[\{"range":\{"start":\{"line":4,/,
);
expect(
  "a hidden setup runs first, and an error in it has no mark",
  `${await run("(twice 4)", { setup: "(defun twice (x) (* 2 x))\n(twice 1)\n" })}\n${await run("1", { setup: '\n(error "no")' })}`,
  "ok\n=> 8\nerror\nstderr setup.lisp:2: no\n",
);
expect(
  "a form that is not closed is named by where it begins, after what ran before it",
  await run("(print 1)\n(let ((x 1))\n  (print x)\n"),
  /^error\nstdout \n1 \nstderr main\.lisp:2: This parenthesis is not closed\n\n\[\{"range":\{"start":\{"line":1,"character":0/,
);
expect(
  "a parenthesis too many and a package that is not there are errors at their lines",
  `${await run("1\n(car '(1)))\n")}\n${await run("1\n(list 1\n  (no:one))")}`,
  /^error\n=> 1\n=> 1\nstderr main\.lisp:2: [\s\S]*error\n=> 1\nstderr main\.lisp:3: There is no package with the name NO\.\n/,
);
expect(
  "an operation on numbers says itself",
  await run("(defun f (x) (/ 1 x))\n(f 0)"),
  /^error\nstderr main\.lisp:2: DIVISION-BY-ZERO in \(\/ 1 0\)\n {2}in F \(main\.lisp:1\)\n/,
);
expect(
  "an error that cannot be printed is told",
  await run(
    "(define-condition bad (error) () (:report (lambda (c s) (declare (ignore c s)) (car 1))))\n(error 'bad)",
  ),
  /^error\nstderr main\.lisp:2: BAD: an error that cannot be printed\n/,
);
expect(
  "`break' ends the run, and *debugger-hook* can go on",
  `${await run('(break "here")\n(print 1)')}\n${await run('(setf *debugger-hook* (lambda (c h) (declare (ignore h)) (print c) (invoke-restart \'go-on)))\n(restart-case (error "x") (go-on () 7))')}`,
  /^error\nstderr main\.lisp:1: BREAK: here\n\(There is no debugger here[\s\S]*ok\nstdout \n#<.*> \n=> 7$/,
);
expect(
  "no program reaches the debugger of ECL, which waits for commands",
  `${await run('(setf *debugger-hook* (lambda (c h) c h (error "in the hook")))\n(error "first")')}\n${await run('(setf ext:*invoke-debugger-hook* nil)\n(error "plain")')}\n${await run("(throw 'end 1)")}`,
  /^error\nstderr main\.lisp:2: in the hook\n[\s\S]*error\nstderr main\.lisp:2: plain\n[\s\S]*error\nstderr main\.lisp:1: SIMPLE-CONTROL-ERROR: THROW: The catch END is undefined\.\n/,
);
expect(
  "a program can end itself, with a code",
  `${await run("(print 1)\n(ext:quit)\n(print 2)")}\n${await run("(unwind-protect (ext:quit 3) (print 1))")}`,
  "ok\nstdout \n1 \nerror\nstdout \n1 \nstderr The program ended itself with code 3\n",
);

// What is full.
const count = "(defun count-up (n) (1+ (count-up (1+ n))))\n(print 1)\n(count-up 0)";
expect(
  "calls that never end are told as that, and the next run is well",
  `${await run(count)}\n${await run("(+ 1 1)")}`,
  /^error\nstdout \n1 \nstderr main\.lisp:3: The calls are nested too deeply: the browser's stack holds no more than \d{3,} here, the last of COUNT-UP\n[\s\S]*\nok\n=> 2$/,
);
expect(
  "a full memory is an error that a program can handle",
  `${await run("(defvar *l* nil)\n(loop (push (make-array 1000000) *l*))")}\n${await run("(handler-case (let ((l nil)) (loop (push (make-array 1000000) l))) (storage-condition () :full))")}`,
  /^error\nstderr main\.lisp:2: STORAGE-EXHAUSTED: The program's data filled the memory it can have, 512 MB\n[\s\S]*\nok\n=> :FULL$/,
);

// Runs apart.
expect(
  "a run knows nothing of the one before: functions, packages, the reader, the printer",
  `${await run("(ext:package-lock :cl nil)\n(set-macro-character #\\! (lambda (s c) (declare (ignore s c)) 1))\n(defun mine () 1)\n(defun cosh (x) x 0)\n(setf *print-base* 2 *read-base* 16)\n(print (cosh 10))")}\n${await run("(list 10 (cosh 0) (fboundp 'mine) (fboundp 'cl-user::!))")}`,
  "ok\n=> T\nstdout \n0 \nok\n=> (10 1.0 NIL NIL)",
);
expect(
  "two runs at once keep apart",
  (
    await Promise.all(
      ["a", "b"].map((name) =>
        run(
          `(defvar *x* "${name}")\n(dotimes (i 3) (princ *x*) (sleep 0.05))\n(defun f () *x*)\n(f)`,
        ),
      ),
    )
  ).join("\n"),
  'ok\nstdout aaa\n=> "a"\nok\nstdout bbb\n=> "b"',
);

/** How the run of a program that never ends does, how much it printed, and the run after it. */
async function endless(text: string) {
  const uri = pkg.open(text, { uri: `playground:///run/${opened++}.lisp` });
  let printed = "";
  const onItems = (items: { data?: unknown }[]) => {
    for (const { data } of items) printed += (data as { text: string }).text;
  };
  const beside = run("(progn (sleep 1) :beside)");
  const ended = await pkg
    .produce({ output: "run", textDocument: { uri }, trigger: "run" }, { timeoutMs: 4000, onItems })
    .then(
      () => "an answer",
      (error: { code?: string }) => error.code,
    );
  return `${ended} ${printed.split("\n").length - 1} ${await beside} ${await run("1")}`;
}
expect(
  "a program that never ends is stopped, and neither the run beside it nor the next feels it",
  await endless('(dotimes (i 1000) (format t "~d~%" i))\n(sleep 0)\n(loop)\n'),
  "timeout 1000 ok\n=> :BESIDE ok\n=> 1",
);
expect(
  "and one that prints without end is stopped too",
  await endless('(loop (write-line "x"))'),
  /^timeout \d{3,} ok\n=> :BESIDE ok\n=> 1$/,
);
expect("no command of the machine is run", await run('(ext:system "echo no")'), "ok\n=> -1");

// The other outputs.
const macros =
  "(defmacro unless* (test &body body) `(when (not ,test) ,@body))\n(defmacro twice (x) `(unless* nil ,x ,x))\n(print (twice (f 1)))\n(print 1)";
expect(
  "the form at the cursor is expanded until it uses no macro of the program",
  await run(macros, { output: "expand", at: [2, 9] }),
  "ok\n(unless* nil (f 1) (f 1))\n(when (not nil) (f 1) (f 1))",
);
expect(
  "a form with no macro says so, and the program before it is not run",
  await run(`(print 1)\n(error "no")\n(car '(1))`, { output: "expand", at: [2, 3] }),
  "ok\nThis form is no use of a macro.",
);
expect(
  "the bytecode of the function at the cursor",
  await run("(defun add (a b)\n  (+ a b))", { output: "bytecode", at: [1, 4] }),
  /^ok\nName: +ADD\n[\s\S]*CALLG +2,\+\n[\s\S]*EXIT$/,
);

// The editor.
expect(
  "every unknown name is marked at its place, and a wrong number of arguments",
  await marks("(defun f (x) (list x yy))\n(print (g 1))\n(gethash 1)\n(f 2)\n"),
  [
    "2 1:22 The variable yy is defined nowhere",
    "2 2:9 The function g is defined nowhere",
    "2 3:2 gethash takes (key hash-table &optional (default nil)), and is given 1 argument",
  ].join("\n"),
);
expect(
  "the compiler's errors are marked, and a form that is not closed",
  await marks("(car 1 2)\n(let ((x 1 2)) x)\n(return-from out 1)\n(no:one)\n(list 1\n (car"),
  [
    "1 5:1 This parenthesis is not closed",
    "1 1:2 CAR: Too many arguments",
    "1 2:2 LET: Ill formed declaration.",
    "1 3:2 RETURN-FROM: Unknown block name OUT.",
    "1 4:2 There is no package with the name NO.",
  ].join("\n"),
);
expect(
  "the editor runs nothing of the document: no form, macro or read-time evaluation",
  await marks(
    [
      "(loop)",
      '(defvar *a* (error "ran"))',
      '(defmacro m () (error "ran"))',
      "(m)",
      '(print \'#.(error "ran"))',
      '(macrolet ((n () (error "ran"))) (n))',
      '(eval-when (:compile-toplevel) (error "ran"))',
      '(print (load-time-value (error "ran")))',
    ].join("\n"),
  ),
  "",
);
expect(
  "a name that the document defines in any way is known",
  await marks(
    [
      "(defpackage :zoo (:use :cl) (:export #:lion))",
      "(in-package :zoo)",
      "(defstruct point x (y 0))",
      "(defstruct (dot (:include point) (:conc-name d-)) z)",
      "(defclass c () ((s :accessor s-of :initarg :s)))",
      "(defmacro def (name) `(defun ,name () 1))",
      "(def lion)",
      "(list (lion) (point-x (make-point :x 1)) (d-z (make-dot :z 1)) (s-of (make-instance 'c)))",
      "(setf (symbol-function 'dyn) #'lion)",
      "(dyn)",
      "(setf level 1)",
      "(print level)",
      "#+ecl (print 1) #-ecl (other)",
      "(labels ((up (n) (down n)) (down (n) (up n))) (up 1))",
    ].join("\n"),
  ),
  "",
);
expect(
  "one text's packages and names are not the next one's",
  `${await marks("(defpackage :one (:use :cl))\n(in-package :one)\n(one::f)")}\n${await marks("(one::f)")}`,
  "2 3:2 The function one::f is defined nowhere\n1 1:2 There is no package with the name ONE.",
);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
