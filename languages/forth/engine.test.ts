import { expect, test } from "vitest";
import { forthDocs, primitiveDocs, summaryOf } from "./docs.ts";
import { failureOf } from "./engine.ts";

const PROGRAM = ": AVERAGE ( a b -- n ) + 2/ ;\n\n10 AVERAGE .\n";

test("an error, its place, and the calls that led there", () => {
  const report = `
in file included from *args*:2:1: 
main.fs:3:4: error: Stack underflow
10 >>>AVERAGE<<< .
Backtrace:
main.fs:1:24:                       0 $31639C + 
kernel/int.fs:391:5:                1 $12F1B4 execute
`;
  expect(failureOf(report, PROGRAM)).toEqual({
    message: "Stack underflow",
    at: { line: 2, from: 3, to: 10 },
    calls: [{ line: 0, word: "+" }],
  });
});

test("an undefined word has its name, and the place counts characters", () => {
  const report = '\nmain.fs:1:9: error: Undefined word\n." é" >>>foo<<<\nBacktrace:\n';
  expect(failureOf(report, '." é"  foo')).toMatchObject({
    message: "Undefined word: foo",
    at: { line: 0, from: 7, to: 10 },
  });
});

test("a name that is missing at a line's end is marked at the word before", () => {
  const report = "\nmain.fs:1:7: error: Attempt to use zero-length string as a name\n>>><<<\n";
  expect(failureOf(report, "CREATE")).toMatchObject({ at: { line: 0, from: 0, to: 6 } });
});

test("in a text that is evaluated, the place is the program's", () => {
  const report = `
in file included from *args*:2:1: 
in file included from main.fs:1:14: 
*evaluated string*:-1:4: error: Division by zero
1 0 >>>/<<<
Backtrace:
`;
  expect(failureOf(report, 's" 1 0 /"    EVALUATE')).toMatchObject({
    message: "Division by zero",
    at: { line: 0, from: 13, to: 21 },
  });
});

test("of a text of several lines that is evaluated, the reason is without its lines", () => {
  const report = `
in file included from main.fs:1:20: 
*evaluated string*:-2:5: error: Division by zero
1 2
 1 0 >>>/<<<
`;
  expect(failureOf(report, 's\\" 1 2\\n 1 0 /"   EVALUATE')).toMatchObject({
    message: "Division by zero",
    at: { line: 0, from: 19, to: 27 },
  });
});

test("line 0 is no place, and one after the last line with text is that line", () => {
  expect(failureOf("\nmain.fs:0:0: error: Return stack overflow\n", "RECURSE")).toEqual({
    message: "Return stack overflow",
    calls: [],
  });
  expect(failureOf("\nmain.fs:3:1: error: Invalid memory address\n", "1 .\n5 >R\n").at).toEqual({
    line: 1,
    from: 0,
    to: 4,
  });
});

test("a report without a place is its last line", () => {
  expect(failureOf("\nuncaught exception: Invalid memory address\n", "x")).toEqual({
    message: "Invalid memory address",
    calls: [],
  });
});

test("the words Gforth's source documents, but not its inner ones", () => {
  const source = `
: accept ( c-addr +n1 -- +n2 ) \\ core
    \\G Get a string of up to @var{n1} characters. Store it.
    \\G More.
    1 ;
: (inner) ( -- ) \\ gforth-internal
: plain ( n -- ) drop ;
`;
  expect(forthDocs(source)).toEqual([
    {
      name: "accept",
      effect: "c-addr +n1 -- +n2",
      summary: "Get a string of up to `n1` characters.",
    },
  ]);
  expect(
    primitiveDocs(`2@	( a_addr -- w1 w2 )		core	two_fetch
""@i{w2} is the content of the cell at @i{a-addr}.""
w2 = a_addr[0];

(x)	( -- )	gforth-internal	paren_x
`),
  ).toEqual([
    {
      name: "2@",
      effect: "a_addr -- w1 w2",
      summary: "`w2` is the content of the cell at `a-addr`.",
    },
  ]);
});

test("a line of Texinfo as Markdown", () => {
  expect(summaryOf("Like @code{@@}, but @emph{fast} (@pxref{Memory}).  Rest")).toBe(
    "Like `@`, but `fast`.",
  );
});
