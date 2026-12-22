import { expect, test } from "vitest";
import { scan as scanWith } from "./scan.ts";
import type { Known } from "./word.ts";
import { WORDS } from "./words.ts";

const forth: Known = {
  builtin: new Set([...WORDS.map(([name]) => name), "TRY", "RESTORE", "ENDTRY"]),
  naming: new Set(WORDS.filter(([, effect]) => effect.includes('"')).map(([name]) => name)),
};
const scan = (source: string) => scanWith(source, forth);
const messages = (source: string) =>
  scan(source).problems.map((p) => `${p.token.line}:${p.token.character} ${p.message}`);

test("a program that is right has no problem", () => {
  for (const source of [
    ': GREET ( -- ) ." IF DO x" 3 0 DO I . LOOP ;\nGREET \\ and foo',
    ": UNLESS POSTPONE 0= POSTPONE IF ; IMMEDIATE\n: C UNLESS 1 THEN ;",
    ": ARRAY CREATE CELLS ALLOT DOES> SWAP CELLS + ;\n9 ARRAY A\n3 a @",
    "0 VALUE V 5 TO V CHAR x . HEX FF",
    "( a comment\n  of two lines ) $FF #10 %11 'x' -1 1.5 1e 2.5E-3 DROP",
    ": dist {: x y | t -- d :} x y - TO t t abs ;",
    "3 0 DO I . LOOP 1 IF 2 THEN",
    ":NONAME DUP ; DROP",
    "SYNONYM same DUP\n1 same",
    ": LATER ( -- xt )\n  STATE @ 0= IF\n    :NONAME\n  ELSE 0 THEN ;",
    ": SAFE TRY 1 IF 0 RESTORE THEN ENDTRY ;",
  ])
    expect(messages(source), source).toEqual([]);
});

test("the ways the control words may meet, as the standard has them", () => {
  for (const body of [
    "BEGIN DUP WHILE 1- REPEAT",
    "BEGIN DUP WHILE 1- DUP WHILE 1- REPEAT THEN",
    "BEGIN DUP WHILE 1- 0= UNTIL ELSE 1 THEN",
    "BEGIN 1- AGAIN",
    "IF 1 ELSE 2 THEN",
    "CASE 1 OF 2 ENDOF 3 OF BEGIN 1 UNTIL ENDOF DROP ENDCASE",
    "9 0 DO I IF LEAVE THEN 2 +LOOP",
    "BEGIN IF 1 THEN DUP UNTIL",
  ])
    expect(messages(`: X ${body} ;`), body).toEqual([]);
});

test("a word nobody defined", () => {
  expect(messages(": SQ dup * ;\n5 sq . FOO ' BAR 5 TO BAZ")).toEqual([
    "1:7 undefined word: FOO",
    "1:13 undefined word: BAR",
    "1:22 undefined word: BAZ",
  ]);
});

test("nothing about a program that reads its own text", () => {
  expect(messages(": MY PARSE-NAME TYPE ;\nMY foo")).toEqual([]);
  expect(messages("0 [IF] this is not code [THEN]")).toEqual([]);
});

test("control words that do not match, at the one that is alone", () => {
  expect(messages(": X IF 1 ;")).toEqual(["0:4 `IF` without `THEN`"]);
  expect(messages(": X 1 THEN ;")).toEqual(["0:6 `THEN` without `IF`"]);
  expect(messages(": X IF 1 ELSE 2 ;")).toEqual(["0:9 `ELSE` without `THEN`"]);
  expect(messages(": X 9 0 DO I . ;")).toEqual(["0:8 `DO` without `LOOP`"]);
  expect(messages(": X 9 0 DO I IF LOOP ;")).toEqual(["0:13 `IF` without `THEN`"]);
  expect(messages(": X 1 WHILE 2 REPEAT ;")).toEqual(["0:6 `WHILE` without `BEGIN`"]);
  expect(messages(": X 1 OF 2 ENDOF ;")).toEqual(["0:6 `OF` without `CASE`"]);
});

test("a definition and a comment without an end", () => {
  expect(messages("1\n: X 1\n: Y 2 ;")).toEqual(["1:0 the definition of `X` has no `;`"]);
  expect(messages(": X 1")).toEqual(["0:0 the definition of `X` has no `;`"]);
  expect(messages("1\n2 ( never closed\n3")).toEqual(["1:2 the comment has no `)`"]);
});

test("a number that Gforth would cut, but not one of two cells", () => {
  expect(
    messages("4294967295 -2147483648 4294967296. $FFFFFFFF 0xDEADBEEF 1E99 10000000000Z"),
  ).toEqual([]);
  expect(messages("1 4294967296 .")).toEqual(["0:2 4294967296 does not fit a cell of 32 bits"]);
  expect(messages("$1ffffffff -$80000001 0x100000000 $-80000001 &5000000000")).toHaveLength(5);
});

test("the words are neither in a comment nor in a text", () => {
  const source = '( dup ) drop \\ swap\n." over" rot';
  expect(scan(source).words.map((w) => w.text)).toEqual(["drop", '."', "rot"]);
});

test("a definition keeps its line and its stack comment", () => {
  expect(scan(": SQ ( n -- n*n ) DUP * ;\nVARIABLE V").definitions).toEqual([
    {
      text: "SQ",
      line: 0,
      character: 2,
      by: ":",
      source: ": SQ ( n -- n*n ) DUP * ;",
      effect: "n -- n*n",
    },
    { text: "V", line: 1, character: 9, by: "VARIABLE", source: "VARIABLE V" },
  ]);
});
