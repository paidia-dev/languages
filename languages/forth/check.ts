/**
 * Checks the Forth package's behaviour beyond the conformance kit's, under
 * Node.js in the world the sandbox frame gives a worker. Run by the
 * `forth-behaviour` check:
 *
 *   node languages/forth/check.ts <package-dir>
 *
 * The kit proves the workers answer; this proves what they answer: the stacks
 * after a run and after each step, the reader's input, each kind of error with its place, what
 * stands in for memory protection (gforth.patch, playground.c), that two
 * programs never meet, and that the grammar colours every word.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";
import { type Grammar, Highlighter } from "@paidia/core/highlight";
import { type Range, STATE_KIND, type State } from "@paidia/protocol";
import { stepText, traceOf } from "../trace.ts";
import type { Words } from "./word.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: check.ts <package-dir>");

const run = await startPackage(dir, { roles: ["outputs"], variant: 0 });

interface Produced {
  status: string;
  stdout: string;
  stderr: string;
  /** How many pieces of text came, one after the other. */
  pieces: number;
  /** The values of the stack and then of the floats', the top first. */
  stack: string[];
  problems: { range: Range; message: string }[];
}

let count = 0;
async function ask(output: "run" | "steps", text: string, stdin?: string, firstLine = 0) {
  const uri = run.open(text, { uri: `playground:///check/p${++count}.fth` });
  return await run.produce(
    {
      output,
      textDocument: { uri, text, firstLine },
      trigger: output === "run" ? "run" : "demand",
      ...(stdin === undefined ? {} : { stdin }),
    },
    { timeoutMs: 60_000 },
  );
}
async function produce(...asked: [text: string, stdin?: string, firstLine?: number]) {
  const { status, items } = await ask("run", ...asked);
  const stream = (name: string) =>
    items
      .filter((i) => i.kind === "text/x-ansi")
      .map((i) => i.data as { stream: string; text: string })
      .filter((d) => d.stream === name)
      .map((d) => d.text)
      .join("");
  const produced: Produced = {
    status,
    stdout: stream("stdout"),
    stderr: stream("stderr"),
    pieces: items.filter((i) => i.kind === "text/x-ansi").length,
    stack: items
      .filter((i) => i.kind === STATE_KIND)
      .flatMap((i) => (i.data as State).groups)
      .flatMap(({ cells }) => cells.map(({ value }) => value)),
    problems: items
      .filter((i) => i.kind === "application/vnd.playground.diagnostics+json")
      .flatMap((i) => i.data as Produced["problems"]),
  };
  return produced;
}

let failed = 0;
function expect(name: string, condition: boolean, detail: () => string) {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${detail()}`);
  }
}
const show = (p: unknown) => JSON.stringify(p, null, 1).slice(0, 3000);

/** What a program prints and leaves on the stack. */
async function prints(
  name: string,
  text: string,
  stdout: string,
  stack: (number | string)[] = [],
  stdin?: string,
) {
  const p = await produce(text, stdin);
  expect(
    name,
    p.status === "ok" && p.stdout === stdout && !p.stderr && p.stack.join() === stack.join(),
    () => show(p),
  );
}

await prints("the stack, the top first", "1 -2 HEX FF", "", [255, -2, 1]);
await prints("the floats", "1 1.5e 2e", "", [1, 2, 1.5]);
await prints("BYE ends a program, and with it the stack", "1 . BYE 2 .", "1 ");
await prints("so does QUIT", "1 . QUIT 2 .", "1 ");
await prints("tabs and Windows line ends", ": TWICE\t2* ;\r\n21\tTWICE .\r\n", "42 ");
await prints("capitals do not count", ": Twice 2* ; 21 tWICE dup . DROP", "42 ");
await prints("text in UTF-8", '." é 日本 𝄞" CR', "é 日本 𝄞\n");
await prints(
  "ACCEPT and KEY read the input; after its end ACCEPT gets nothing",
  "CREATE TEXT 9 ALLOT  TEXT 9 ACCEPT . KEY EMIT KEY? . KEY EMIT KEY . KEY? . TEXT 9 ACCEPT .",
  "3 x-1 y10 0 0 ",
  [],
  "Ada\nxy\n",
);
await prints(
  "input outside ASCII, by line, by byte and by character",
  "CREATE TEXT 40 ALLOT  TEXT 40 ACCEPT DUP . TEXT SWAP TYPE SPACE  KEY . KEY . XKEY . KEY EMIT TEXT 40 ACCEPT . STDIN SLURP-FID TYPE",
  "10 Zoë Smith 195 171 233 !0 Größe\nend",
  [],
  "Zoë Smith\nëé!\nGröße\nend",
);
await prints(
  "Gforth reads and counts characters, not bytes",
  "CHAR é . 'é' . 960 XEMIT SPACE S\" é日\" 2DUP X-WIDTH . NIP . 233 EMIT",
  "233 233 π 3 5 \uFFFD",
);
await prints(
  "a file, which lasts as long as the run",
  `VARIABLE FILE  S" a.txt" R/W CREATE-FILE THROW FILE !
S" first" FILE @ WRITE-LINE THROW  S" second" FILE @ WRITE-LINE THROW  FILE @ FLUSH-FILE THROW
12 0 FILE @ RESIZE-FILE THROW  0 0 FILE @ REPOSITION-FILE THROW
PAD 80 FILE @ READ-LINE THROW . PAD SWAP TYPE SPACE FILE @ FILE-SIZE THROW D. FILE @ CLOSE-FILE .`,
  "-1 first 12 0 ",
);
await prints("MS waits", "UTIME 30 MS UTIME 2SWAP D- 20000 0 D< .", "0 ");
await prints("a file of the run before is gone", 'S" a.txt" R/O OPEN-FILE 0= . DROP', "0 ");
await prints(
  "what the reading of a program leaves out",
  "1 .\n0 [IF]\n2 .\n[THEN] ( 3 .\n) 4 .",
  "1 4 ",
);
await prints(
  "a word list, a structure, and a word that takes the next one",
  'WORDLIST CONSTANT W  GET-CURRENT W SET-CURRENT : X 7 ; SET-CURRENT\nS" X" W SEARCH-WORDLIST . EXECUTE .\nBEGIN-STRUCTURE POINT FIELD: P.X FIELD: P.Y END-STRUCTURE POINT .\n: SAY PARSE-NAME TYPE ; SAY hello',
  "-1 7 8 hello",
);

await prints(
  "SEE of a word in C, and on",
  "SEE DUP 1 .",
  "\nPrimitive dup  \\ part of the engine, written in C\n1 ",
);
await prints(
  "library files",
  `REQUIRE string.fs REQUIRE random.fs 10 RANDOM 10 U< .
REQUIRE struct.fs STRUCT CELL% FIELD P-X CELL% FIELD P-Y END-STRUCT P% P% %SIZE .
REQUIRE mini-oof2.fs OBJECT CLASS CELL +FIELD X END-CLASS C 5 .`,
  "-1 8 5 ",
);
await prints(
  "ttester.fs: what a test leaves, on both stacks",
  `REQUIRE ttester.fs
TESTING what no word defines
T{ 1 2 + -> 3 }T T{ -> }T T{ 1e 2e -> 1e 2e }T
TRUE VERBOSE !
TESTING floats
T{ 1 -> 2 }T
T{ 1 2 -> 1 }T
T{ 0.1e 0.2e F+ -> 0.3e }T
SET-NEAR T{ 0.1e 0.2e F+ -> 0.3e }T T{ 1e -> 1.1e }T
#ERRORS @ . DEPTH .`,
  `TESTING floats
INCORRECT RESULT: T{ 1 -> 2 }T
WRONG NUMBER OF RESULTS: T{ 1 2 -> 1 }T
INCORRECT RESULT: T{ 0.1e 0.2e F+ -> 0.3e }T
INCORRECT RESULT: SET-NEAR T{ 0.1e 0.2e F+ -> 0.3e }T T{ 1e -> 1.1e }T
4 0 `,
);

// A program can catch an error, and what a memory fault is elsewhere is one here too.
await prints(
  "a caught error is a number",
  `: T CATCH . CLEARSTACK FCLEARSTACK ;
1 0 ' / T  ' DROP T  ' FDROP T  -1 ' @ T  ' ABORT T  : A 1 ABORT" a" ; ' A T  5 ' EXECUTE T`,
  "-10 -4 -45 -9 -1 -2 -9 ",
);
await prints(
  "so is a stack that is full or read past its end",
  `: T CATCH . CLEARSTACK FCLEARSTACK ;
: T1 BEGIN 1 AGAIN ;  ' T1 T  : T2 RECURSE 1 ;  ' T2 T  : T3 BEGIN 1e AGAIN ;  ' T3 T
: T4 BEGIN DROP AGAIN ;  ' T4 T  1 3 ' PICK T  : T5 RP0 @ RP! R> . ;  ' T5 T`,
  "-3 -5 -44 -4 -4 -6 ",
);
{
  // Below the module's data is nothing. Elsewhere the system would stop each of these.
  const reads = "@ C@ W@ L@ 2@ F@ SF@ DF@ COUNT".split(" ").map((w) => `0 ' ${w} T`);
  const writes = "! C! W! L! +!".split(" ").map((w) => `1 0 ' ${w} T`);
  const ranges = [
    "0 5 ' TYPE T",
    "0 5 ' ERASE T",
    "0 PAD 5 ' MOVE T",
    "PAD 0 5 ' MOVE T",
    "0 PAD 5 ' CMOVE T",
    "0 5 PAD 5 ' COMPARE T",
    'S" abc" 0 2 \' SEARCH T',
    "0 5 ' >FLOAT T",
    "0 5 BL ' SCAN T",
    "0 5 ' ACCEPT T",
    "2000 ' @ T",
    "5 1000000 ' ! T",
    "PAD -3 ' TYPE T",
    "-1 5 ' TYPE T",
    "PAD ' FREE T",
    ": TWICE 9 ALLOCATE THROW DUP FREE THROW FREE ;  ' TWICE T",
    "PAD 9 ' RESIZE T",
    "9 0 ' ATOMIC!@ T",
  ];
  const all = [...reads, ...writes, ...ranges, "1 0 2 ' 2! T"];
  await prints(
    "a word that reads or writes where nothing is",
    `: T CATCH . CLEARSTACK FCLEARSTACK ;\n1e 1e\n${all.join("\n")}`,
    "-9 ".repeat(all.length),
    [],
    "abcdef\n",
  );
}

// Each error at its word, with what was printed before it.
for (const [name, source, message, at] of [
  ["an undefined word", "1 .\n2 FOO", "Undefined word: FOO", "FOO"],
  ["one with text before it", '." é"  foo', "Undefined word: foo", "foo"],
  ["one after '", "' foo", "Undefined word: foo", "foo"],
  ["a division by 0", ": HALF 0 / ;\n4 HALF", "Division by zero", "HALF"],
  ["an address outside the memory", "-1 @", "Invalid memory address", "@"],
  ["an execution token that is not one", "1 .\n5 EXECUTE", "Invalid memory address", "EXECUTE"],
  ["endless recursion", ": F RECURSE 1 ;\nF", "Return stack overflow", "F"],
  ["a stack without an end", ": F BEGIN 1 AGAIN ;\nF", "Stack overflow", "F"],
  ["a program without an end", ": F BEGIN 1000 ALLOT 1 , AGAIN ;\nF", "Dictionary overflow", "F"],
  ['ABORT"', ': CHECK ABORT" too big" ;\n1 CHECK', "too big", "CHECK"],
  ["ABORT", "1 . ABORT", "the program stopped itself with ABORT", "ABORT"],
  ["a number thrown", "1 . 42 THROW", "error #42", "THROW"],
  ["an error after text outside ASCII", ': X 0 / ; ." é日𝄞" 1 X', "Division by zero", "X"],
  ["a store past the dictionary", ": F BEGIN 1 , AGAIN ;\nF", "Dictionary overflow", "F"],
  ["memory that is not there", "1 .\n-1 ALLOCATE THROW", "Out of memory", "THROW"],
  ["RECURSE outside a definition", "1 .\nRECURSE", "Return stack overflow", "RECURSE"],
  ["one at the end of a line of its own", "1 .\n5 >R", "Invalid memory address", "5 >R"],
  [
    "an error in a text of two lines",
    'S\\" 1 2\\n 1 0 /" EVALUATE',
    "Division by zero",
    "EVALUATE",
  ],
  ["a file that is not there", "REQUIRE mine.fs", "No such file or directory", "mine.fs"],
  ["an empty stack", "1 .\nDROP", "Stack underflow", "DROP"],
  ["an empty stack of floats", "FDROP", "Floating-point stack underflow", "FDROP"],
  ["an empty return stack", ": F RP0 @ RP! R> ;\nF", "Return stack underflow", "F"],
  ["the end of the input", "KEY", "the program reads more than the input holds", "KEY"],
  ["an unclosed IF", ": X IF 1 ;\n", "Control structure mismatch", ";"],
  ["an unclosed definition", "1 .\n: X 1 2\n3", "the definition has no `;`", ": X 1 2"],
  ["a missing name", "1 VARIABLE", "Attempt to use zero-length string as a name", "VARIABLE"],
  ["an error in a text", 'S" 1 0 /" EVALUATE', "Division by zero", "EVALUATE"],
  ["a text at no address", "1 .\n0 5 EVALUATE", "Invalid memory address", "0 5 EVALUATE"],
  [
    "a word that ends the reading of the program",
    "1 .\n: F RDROP ; F 2 .\n3 .",
    "the program ended here: a word dropped its own return address",
    ": F RDROP ; F 2 .",
  ],
] as [string, string, string, string][]) {
  const p = await produce(source);
  const [found] = p.problems;
  const line = found ? (source.split("\n")[found.range.start.line] ?? "") : "";
  expect(
    `${name}: ${message}`,
    p.status === "error" &&
      p.stderr.includes(`line ${(found?.range.start.line ?? -1) + 1}: ${message}\n`) &&
      found?.message === message &&
      line.slice(found.range.start.character, found.range.end.character) === at &&
      p.stack.length === 0,
    () => show(p),
  );
}

{
  // The return stack of the interpreter itself, destroyed: no line is known any more.
  const p = await produce("1 .\n: F R> R> R> ; F 2 .");
  expect(
    "a program that damages Gforth's memory",
    p.status === "error" &&
      p.stderr === "\nthe program has damaged Gforth's own memory\n" &&
      p.problems.length === 0,
    () => show(p),
  );
}
await prints(
  "a program that catches many faults goes on",
  ": F 3000 0 DO -1 ['] @ CATCH 2DROP 0 ['] @ CATCH 2DROP LOOP ; F 5 .",
  "5 ",
);
{
  const numbers = "4294967295 -2147483648 $FFFFFFFF 'a' 4294967296. 2DROP";
  const large = ["4294967296", "-3000000000", "$1FFFFFFFF", "99999999999999999999"];
  const p = await produce(`${numbers}\n${large.join("\n")}\n: WIDE [ HEX ] 1FFFFFFFF ;`);
  expect(
    "a number that a cell cuts gets a warning, in every base",
    p.stderr.replace(/^line 1: warning: '4294967296\.' is .*\n/, "") ===
      [...large, "1FFFFFFFF"]
        .map((n, i) => `line ${i + 2}: warning: ${n} does not fit a cell of 32 bits\n`)
        .join(""),
    () => show(p),
  );
}
{
  const p = await produce(": F 3 0 DO I ~~ DROP 60 MS LOOP ;\n: X ASSERT( 0 ) ;\n\nF X", "", 1);
  expect(
    "~~ and ASSERT( say where they are, and at once",
    p.pieces >= 3 &&
      p.stderr.startsWith("line 1 of the setup: <1> #0 \nline 1 of the setup: <1> #1 \n") &&
      p.stderr.includes("\nline 1: failed assertion\nline 3: assertion failed\n"),
    () => show(p),
  );
}
{
  const p = await produce("1. 2DROP\n: DUP DUP ;\n: LATER ;\n: LATER ;");
  expect(
    "Gforth's warnings, without the places in its own source",
    p.status === "ok" &&
      /^line 1: warning: '1\.' is a double-cell integer.*\nline 2: warning: redefined dup with DUP.*\nline 4: warning: redefined LATER.*\nline 3: warning: original location\n$/.test(
        p.stderr,
      ),
    () => show(p),
  );
}
{
  // Two lines of the page's own come first: the reader's line 1 is the document's third.
  const p = await produce(": HALF 0 / ;\n: OF-SETUP HALF ;\n: MINE OF-SETUP ;\n4 MINE", "", 2);
  expect(
    "lines the page hides",
    p.stderr ===
      "line 2: Division by zero\n  line 1 of the setup, at /\n  line 2 of the setup, at HALF\n  line 1, at OF-SETUP\n" &&
      p.problems[0]?.range.start.line === 3,
    () => show(p),
  );
}

{
  // Two playgrounds on a page share the worker, and a run may be asked for during another.
  const program = (n: number) =>
    `VARIABLE V ${n} V !  : MINE ${n} ;\n: F 200000 0 DO V @ MINE <> ABORT" mixed" LOOP ; F\nPAD 9 ACCEPT PAD SWAP TYPE MINE . ${n}`;
  const [one, two] = await Promise.all([
    produce(program(1), "one\n"),
    produce(program(2), "two\n"),
  ]);
  expect(
    "two programs at once never meet",
    one.stdout === "one1 " &&
      two.stdout === "two2 " &&
      one.stack.join() === "1" &&
      two.stack.join() === "2" &&
      !one.stderr &&
      !two.stderr,
    () => show([one, two]),
  );
  await prints("a new run starts afresh", "DEPTH . BASE @ . [DEFINED] MINE .", "0 10 0 ");
}

// The steps.
async function steps(name: string, text: string, wanted: string[], stdin?: string) {
  const { items } = await ask("steps", text, stdin);
  const said = traceOf(items)
    .steps.map(stepText)
    .join("\n")
    .replace(/address \d+/g, "address");
  expect(name, said === wanted.join("\n"), () => said);
}
await steps(
  "a step for each word, also in a definition, with the stacks and the variables",
  `VARIABLE X  \\ a comment
: PUT ( n -- ) [ 2 ] LITERAL * DUP IF X ! ELSE DROP THEN ;
300 PUT  CREATE A 1 , 2 ,  A CELL+ @ X +!
." Hello"  1.5e F.`,
  [
    "VARIABLE X | X: 0, new",
    "300 | 300, new",
    "PUT",
    "LITERAL | 2, new",
    "* | 600, was 300",
    "DUP | 600, new",
    "IF",
    "X | X (address), new",
    "! | X: 600, was 0",
    "CREATE A | A: empty, new",
    "1 | 1, new",
    ", | A: 1, was empty",
    "2 | 2, new",
    ", | A: 1 2, was 1",
    "A | A (address), new",
    "CELL+ | A+4 (address), was A",
    "@ | 2, was A+4",
    "X | X (address), new",
    "+! | X: 602, was 600",
    '." Hello" | Prints "Hello".',
    "1.5e | 1.5, new",
    'F. | Prints "1.5 ".',
  ],
);
{
  const { items } = await ask("steps", "CREATE A 1 , 2 ,  A CELL+  7 DROP DROP");
  const states = traceOf(items).steps.map((step) => JSON.stringify(step.items));
  expect(
    "the drawing hears how deep the stack gets, how many numbers an array has, and which one an address is of",
    states.every((state) => state.includes('"room":2')) &&
      states.at(-1)?.includes('"value":"1 2","count":2') === true &&
      states.some((state) => state.includes('"to":{"name":"A","index":1}')),
    () => states.join("\n"),
  );
}
await steps("the word that fails is the last step", ": HALF 0 / ;\n4 HALF", [
  "4 | 4, new",
  "HALF",
  "0 | 0, new",
  "/ | line 2: Division by zero\n  line 1, at /\n",
]);
await steps("also one that Gforth cannot compile", "1\n: X 2 PLUS ;", [
  "1 | 1, new",
  "PLUS | line 2: Undefined word: PLUS\n",
]);
await steps("the steps read the input", "KEY EMIT", ["KEY | 107, new", 'EMIT | Prints "k".'], "k");
{
  const { status, items } = await ask("steps", ": F 0 BEGIN 1+ AGAIN ; F");
  const { steps, more } = traceOf(items);
  expect(
    "a program without an end has a thousand steps, and more",
    status === "ok" && steps.length === 1000 && more === true,
    () => `${status} ${steps.length}`,
  );
}

// Every word of the standard has a colour, in capitals and in small letters.
{
  const { words } = JSON.parse(readFileSync(join(dir, "words.json"), "utf8")) as Words;
  const grammar = JSON.parse(readFileSync(join(dir, "forth.tmLanguage.json"), "utf8")) as Grammar;
  const highlighter = new Highlighter([grammar]);
  const plain = words.filter(
    ({ name, url }) =>
      url &&
      ![name, name.toLowerCase()].every((text) =>
        highlighter
          .tokenize(grammar.name, text)
          .some((t) => t.from === 0 && t.to === name.length && t.classes),
      ),
  );
  expect("the grammar colours every word", words.length > 300 && plain.length === 0, () =>
    show(plain.map((w) => w.name)),
  );
}

run.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
