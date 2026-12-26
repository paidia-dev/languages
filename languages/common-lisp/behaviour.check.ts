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
  /** How many lines of the text are the page's own, before the reader's. */
  firstLine?: number;
  /** The cursor, for an output that needs one. */
  at?: [line: number, character: number];
}

/** The status of a run and its items, each stream or kind before its text. */
async function run(text: string, { output = "run", firstLine = 0, at }: Given = {}) {
  const uri = pkg.open(text, { uri: `playground:///run/${opened++}.lisp` });
  const [line = 0, character = 0] = at ?? [];
  const result = await pkg.produce(
    {
      output,
      textDocument: { uri, text, firstLine },
      trigger: output === "run" ? "run" : "demand",
      ...(at ? { range: { start: { line, character }, end: { line, character } } } : {}),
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
  "a value that holds itself is shown with labels, one that is there twice without, a long one cut",
  await run(
    [
      "(let ((l (list 1))) (setf (cdr l) l) l)",
      "(let ((l (list 1))) (list l l))",
      "(let ((v (make-array '(1 2) :initial-element 0))) (setf (aref v 0 1) v) v)",
      "(defstruct node name parent (children nil))",
      "(defun tree (depth parent)",
      "  (let ((node (make-node :name depth :parent parent)))",
      "    (dotimes (i (min depth 3) node) (push (tree (1- depth) node) (node-children node)))))",
      "(tree 1 nil)",
      "(count #\\# (let ((*print-circle* t)) (prin1-to-string (tree 6 nil))))",
      "(tree 6 nil)",
    ].join("\n"),
  ),
  /^ok\n=> #1=\(1 \. #1#\)\n=> \(\(1\) \(1\)\)\n=> #1=#2A\(\(0 #1#\)\)\n=> #1=#S\(NODE :NAME 1 :PARENT NIL\s+:CHILDREN \(#S\(NODE :NAME 0 :PARENT #1# :CHILDREN NIL\)\)\)\n=> \d+\n=> #1=#S\(NODE/,
);
expect(
  "a list shows 200 elements, and what a method prints is the method's",
  await run(
    [
      "(loop repeat 201 collect 1)",
      "(defstruct pair (one nil) (other nil))",
      "(defvar *asked* 0)",
      '(defmethod print-object ((p pair) stream) (incf *asked*) (format stream "<~a>" (pair-one p)))',
      "(let ((p (make-pair :one 1))) (setf (pair-other p) p) p)",
      "*asked*",
    ].join("\n"),
  ),
  /^ok\n=> \((?:1\s+){200}\.\.\.\)\n=> <1>\n=> 1$/,
);
expect(
  "what is printed comes in its order, on its stream",
  await run('(princ 1)\n(princ 2 *error-output*)\n(princ 3)\n(warn "careful")\n'),
  /^ok\nstdout 1\nstderr 2\nstdout 3\nstderr .*[Ww]arning.*careful/s,
);
expect(
  "and so inside one form",
  await run('(progn (princ "a") (format *error-output* "b~%") (princ "c") (values))'),
  "ok\nstdout a\nstderr b\n\nstdout c",
);
expect(
  "`step' evaluates its form, and the program goes on; there is no listener",
  await run("(step (+ 1 2))\n(print :after)\n(si::tpl)\n(print :never)"),
  /^error\n=> 3\nstdout \n:AFTER \nstderr main\.lisp:3: There is no listener here\n/,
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
  "a hidden line with characters of any width hides no value after it",
  await run("(list 1) ; 🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂\n(list 2)", { firstLine: 1 }),
  "ok\n=> (2)",
);
expect(
  "the last hidden line is hidden, and the next is the first",
  `${await run('1\n(error "a")\n2', { firstLine: 2 })}${await run('1\n2\n(error "b")', { firstLine: 2 })}`,
  /^error\nstderr setup\.lisp:2: a\nerror\nstderr main\.lisp:1: b\n/,
);
expect(
  "of a long form its first line is marked, and of many calls the first and the last are named",
  await run(
    "(defun down (n)\n  (if (zerop n)\n      (car 1)\n      (1+ (down (1- n)))))\n(list\n 1\n (down 20))",
  ),
  /^error\nstderr main\.lisp:5: SIMPLE-TYPE-ERROR: .*\n(?:.*\n)?.*CONS\n(?: {2}in DOWN \(main\.lisp:1\)\n){8} {2}…\n(?: {2}in DOWN \(main\.lisp:1\)\n){3}\n\[\{"range":\{"start":\{"line":4,"character":0\},"end":\{"line":4,"character":5\}\}/,
);
expect(
  "a program that changes how numbers are printed has its errors at their places",
  await run('(setf *print-base* 2 *print-radix* t)\n\n\n(error "no")'),
  /^error\nstderr main\.lisp:4: no\n/,
);
expect(
  "a hidden setup runs first, and an error in it has no mark",
  `${await run("(defun twice (x) (* 2 x))\n(twice 1)\n(twice 4)", { firstLine: 2 })}\n${await run('\n(error "no")\n1', { firstLine: 2 })}`,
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
  "one that ECL does not name says what is wrong, and so does a question with nobody to answer",
  `${await run("(exp 1000.0)")}\n${await run('(y-or-n-p "Well?")')}`,
  /^error\nstderr main\.lisp:1: FLOATING-POINT-OVERFLOW: The result is too large for a float\n[\s\S]*END-OF-FILE: The program read past the end of its input\n/,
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
  "ok\nstdout \n1 \nerror\nstdout \n1 \nstderr The program ended with exit status 3.\n",
);

// What is full.
const count = "(defun count-up (n) (1+ (count-up (1+ n))))\n(print 1)\n(count-up 0)";
expect(
  "calls that never end are told as that, and the next run is well",
  `${await run(count)}\n${await run("(+ 1 1)")}`,
  /^error\nstdout \n1 \nstderr main\.lisp:3: The calls are nested too deeply: the stack holds no more than \d{5} here, the last of COUNT-UP\n[\s\S]*\nok\n=> 2$/,
);
expect(
  "calls nested in many stacks return, are left and are cleaned up after, as in one",
  await run(
    [
      "(defvar *cleaned* 0)",
      "(defun sum (list) (if list (+ (first list) (sum (rest list))) 0))",
      "(defun down (n f)",
      "  (if (zerop n) (funcall f) (unwind-protect (1+ (down (1- n) f)) (incf *cleaned*))))",
      "(sum (loop for i to 9000 collect i))",
      "(down 9000 (lambda () 0))",
      "(catch 'out (down 9000 (lambda () (throw 'out :thrown))))",
      '(handler-case (down 9000 (lambda () (error "deep"))) (error (e) (princ-to-string e)))',
      "(restart-case (down 3000 (lambda () (invoke-restart 'back 7))) (back (x) (* 2 x)))",
      "*cleaned*",
      "(sum (loop for i to 9000 collect i))",
      "(down 1000 (lambda () (ext:quit 4)))",
    ].join("\n"),
  ),
  'error\n=> 40504500\n=> 9000\n=> :THROWN\n=> "deep"\n=> 14\n=> 30000\n=> 40504500\nstderr The program ended with exit status 4.\n',
);
expect(
  "the function named is the program's, not a form that `eval' was given",
  await run("(defun again () (eval '(again)))\n(again)"),
  /^error\nstderr main\.lisp:2: The calls are nested too deeply: the stack holds no more than \d{4,} here, the last of AGAIN\n/,
);
const through = "(defun through (n) (first (mapcar (lambda (x) (1+ (through x))) (list (1+ n)))))";
expect(
  "calls through ECL's own functions fill its stack, which a program can handle",
  `${await run(`${through}\n(through 0)`)}\n${await run(`${through}\n(handler-case (through 0) (storage-condition () :full))\n(+ 1 1)`)}`,
  /^error\nstderr main\.lisp:2: The calls are nested too deeply: the stack holds no more than \d{4} here, the last of THROUGH\n[\s\S]*\nok\n=> :FULL\n=> 2$/,
);
expect(
  "and once they have ended the program has its stacks again, and all its memory",
  await run(
    `${through}\n(dotimes (i 5) (block nil (handler-bind ((storage-condition (lambda (c) c (return)))) (through 0))))\n(length (loop for i below 100000 collect (list i)))`,
  ),
  "ok\n=> NIL\n=> 100000",
);
expect(
  "a macro that expands without end is named, also of two that use each other and inside a function",
  `${await run("(defmacro again (x) `(1+ (again ,x)))\n(again 1)")}${await run(
    "(defmacro ping (x) `(list (pong ,x)))\n(defmacro pong (x) `(list (ping ,x)))\n(defun f () (when t (ping 1)))",
  )}`,
  /^error\nstderr main\.lisp:2: The macro AGAIN expands without end, or too deeply: what it expands to uses it again\n[\s\S]*stderr main\.lisp:3: The macro P[IO]NG expands without end/,
);
expect(
  "a local one is told too, and code that is nested itself, though it uses a macro once",
  `${await run("(macrolet ((again (x) `(1+ (again ,x)))) (again 1))")}${await run(
    "(defmacro one () 1) (defvar *f* '(one))\n(dotimes (i 100000) (setf *f* (list '1+ *f*)))\n(eval *f*)",
  )}`,
  /^error\nstderr main\.lisp:1: This code is nested too deeply to be compiled, or a macro in it expands without end\n[\s\S]*stderr main\.lisp:3: This code is nested too deeply to be compiled/,
);
expect(
  "objects that print each other nest 1,000 deep, again and again and after a loop of other calls",
  await run(
    '(defclass box () ((next :initarg :next :reader next)))\n(defmethod print-object ((b box) stream) (format stream "<~a>" (next b)))\n(defun boxes (n) (let ((b 0)) (dotimes (i n b) (setf b (make-instance \'box :next b)))))\n(defun up (n) (if (zerop n) 0 (1+ (up (1- n)))))\n(dotimes (i 100) (up 300))\n(loop for n from 200 to 1000 by 200 collect (length (princ-to-string (boxes n))))',
  ),
  "ok\n=> NIL\n=> (401 801 1201 1601 2001)",
);
expect(
  "data nested too deeply is told as that inside 300 calls too",
  await run(
    "(defun deep () (let ((l nil)) (dotimes (i 1000000 l) (setf l (list l)))))\n(defun at (n) (if (zerop n) (equal (deep) (deep)) (not (at (1- n)))))\n(at 300)",
  ),
  /^error\nstderr main\.lisp:3: This data is nested too deeply for the stack, or it holds itself\n/,
);
expect(
  "data nested too deeply is told as that, not as calls",
  await run(
    "(defun nest (n) (let ((l nil)) (dotimes (i n l) (setf l (list l)))))\n(progn (equal (nest 100000) (nest 100000)) (copy-tree (nest 100000)))",
  ),
  /^error\nstderr main\.lisp:2: This data is nested too deeply for the stack, or it holds itself\n/,
);
expect(
  "a full memory is an error that a program can handle",
  `${await run("(defvar *l* nil)\n(loop (push (make-array 1000000) *l*))")}\n${await run("(handler-case (let ((l nil)) (loop (push (make-array 1000000) l))) (storage-condition () :full))")}`,
  /^error\nstderr main\.lisp:2: STORAGE-EXHAUSTED: The program's data filled the memory it can have, 512 MB\n[\s\S]*\nok\n=> :FULL$/,
);
expect(
  "it is the 512 MB that the message names",
  await run(
    "(let ((l nil)) (handler-case (loop (push (make-array 1000000) l)) (storage-condition () (length l))))",
  ),
  /^ok\n=> 13\d$/,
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

/** How the run of a program that never ends does, how much it printed, `beside`, and the run after it. */
async function endless(text: string, beside: Promise<string> | "alone") {
  const uri = pkg.open(text, { uri: `playground:///run/${opened++}.lisp` });
  let printed = "";
  const onItems = (items: { data?: unknown }[]) => {
    for (const { data } of items) printed += (data as { text: string }).text;
  };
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
  await endless(
    '(dotimes (i 1000) (format t "~d~%" i))\n(sleep 0)\n(loop)\n',
    run("(progn (sleep 1) :beside)"),
  ),
  "timeout 1000 ok\n=> :BESIDE ok\n=> 1",
);
expect(
  "one that printed much and then computes shows each line as it prints it",
  await endless(
    [
      '(dotimes (i 10600) (format t "~d~%" i))',
      "(let ((end (+ (get-internal-real-time) (/ internal-time-units-per-second 2))))",
      "  (loop until (> (get-internal-real-time) end)))",
      '(format t "step~%")',
      '(format t "loss~%")',
      "(loop)",
    ].join("\n"),
    "alone",
  ),
  "timeout 10602 alone ok\n=> 1",
);
expect(
  "and one that prints without end is stopped too, by its time or by the host's bound on lines",
  await endless('(loop (write-line "x"))', "alone"),
  /^(timeout|output-too-long) \d{3,} alone ok\n=> 1$/,
);
/** What a program that sleeps for good has shown, which then is stopped. */
async function asleep(text: string) {
  const uri = pkg.open(text, { uri: `playground:///run/${opened++}.lisp` });
  const stop = new AbortController();
  let printed = "";
  const onItems = (items: { data?: unknown }[]) => {
    for (const { data } of items) printed += (data as { text: string }).text;
    stop.abort();
  };
  await pkg
    .produce(
      { output: "run", textDocument: { uri }, trigger: "run" },
      { timeoutMs: 60_000, onItems, signal: stop.signal },
    )
    .catch(() => {});
  return printed;
}
expect(
  "a program that sleeps has shown first what it printed",
  await asleep('(princ "a")\n(sleep 1000)'),
  "a",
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
  "a macro that gives itself is expanded once, and an error in a form before the cursor names it",
  `${await run("(defmacro self () '(self))\n(self)", { output: "expand", at: [1, 2] })}\n${await run('(print "🙂")\n(defvar *x* (car 5))\n(when 1 2)', { output: "expand", at: [2, 2] })}\n${await run("(defmacro bad (x) (car x))\n(bad 1)", { output: "expand", at: [1, 2] })}`,
  /^ok\n\(self\)\nerror\nstderr This form needs those before it, and one of them fails:\nmain\.lisp:2: SIMPLE-TYPE-ERROR: [\s\S]*\nerror\nstderr main\.lisp:2: SIMPLE-TYPE-ERROR: /,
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

expect(
  "a form that only acts shows no value",
  await run("(finish-output)\n(force-output)\n(sleep 0)\n(list 1)"),
  "ok\n=> (1)",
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
      '(macrole\\T ((n () (error "ran"))) (n))',
      '(print (LOAD-|TIME|-value (error "ran")))',
      '(ext:compiler-let ((*a* (error "ran"))) 1)',
      '(defpackage :zz (:use :cl) (:documentation (error "ran")) (:lock (error "ran")))',
      "(in-package :zz)",
      "(print 1d99999999)",
    ].join("\n"),
  ),
  "",
);
expect(
  "a form that uses a macro of the document is not compiled, for ECL does not know what it means",
  await marks(
    "(defmacro with ((name value) &body body) `(let ((,name ,value)) ,@body))\n(print (with (x 1) (car x 2)))",
  ),
  "",
);
expect(
  "after a form that changes the reader nothing is checked, and it says so; its name in a text is none",
  await marks(
    '(defun f () "Not *readtable*." 1)\n(print one)\n(set-macro-character #\\! (lambda (s c) c (read s)))\n(print !two)',
  ),
  "4 3:2 This may change how the text after this form is read, so that is not checked\n2 2:8 The variable one is defined nowhere",
);
expect(
  "lists too deep for the editor are told, and the next text is checked",
  `${await marks(`'${"(".repeat(100_000)}${")".repeat(100_000)}`)}\n${await marks(`(print ${"(list ".repeat(900)}${")".repeat(900)})`)}\n${await marks("(f)")}`,
  /^1 1:1002 More than 1000 lists are around this one\n[\s\S]*2 1:2 The function f is defined nowhere$/,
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
      "(print (list (d-x (make-dot :x 1)) '#S(point :x 1)))",
      "(multiple-value-setq (quotient rest-of-it) (floor 7 2))",
      "(setf one 1 (values two three) (floor 7 2))",
      "(print (list quotient rest-of-it one two three))",
      "(define-setf-expander lastguy (x) (values nil nil nil nil x))",
      "(push 2 (lastguy (list 1)))",
      "(defun outer () (defun inner () 1) (inner))",
    ].join("\n"),
  ),
  "",
);
expect(
  "a call with the standard's parameters has no mark, where ECL's documentation has others",
  await marks(
    [
      "(last '(1 2) 2)",
      "(count-if-not #'oddp '(1 2) :start 1)",
      "(constantp 1 nil)",
      "(macro-function 'when nil)",
      '(pathname-name "a" :case :local)',
      "(lcm)",
      "(gethash 1 (make-hash-table))",
      "(gethash 1 (make-hash-table) 2 3)",
      "(last)",
    ].join("\n"),
  ),
  [
    "2 8:2 gethash takes (key hash-table &optional (default nil)), and is given 4 arguments",
    "2 9:2 last takes (list &optional (n 1)), and is given 0 arguments",
  ].join("\n"),
);

/** What the editor answers for a place in a text. */
async function ask(method: "hover" | "definition", text: string, character: number) {
  const uri = pkg.open(text, { uri: `playground:///ask/${opened++}.lisp` });
  const answer = await pkg.request(`textDocument/${method}`, {
    textDocument: { uri },
    position: { line: 0, character },
  });
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  return JSON.stringify(answer);
}
expect(
  "a name with its package has a hover, and the parameters are the right ones",
  `${await ask("hover", "(ext:getenv 1)", 6)}\n${await ask("hover", "(last l)", 2)}`,
  /ext:getenv[\s\S]*package `EXT`[\s\S]*\(last list &optional \(n 1\)\)/,
);
expect(
  "the definition of a local name is where it is bound, not that of the same name outside",
  await ask("definition", "(progn (defvar x 1) (let ((x 2)) (print x)))", 41),
  /"range":\{"start":\{"line":0,"character":27\},"end":\{"line":0,"character":28\}\}/,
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
