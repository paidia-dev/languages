/**
 * Checks what the Standard ML package promises beyond its examples: the Basis library that is
 * there, reals by its rules, the place and the words of an error, and a recursion without an end.
 *
 *   node languages/sml/behaviour.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { started } from "../_dotnet/check.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");
const { check, end, run } = await started(dir, ["outputs"]);

/** What a program of one binding per line prints: the values, without names and types. */
const values = async (...expressions: string[]) => {
  const { out, err, diagnostics } = await run(expressions.map((e) => `val it = ${e}\n`).join(""));
  assert.equal(err + diagnostics.map((d) => d.message).join(), "");
  return out
    .trimEnd()
    .split("\n")
    .map((line) => line.replace(/^val it = (.*) : .*$/, "$1"));
};

await check("reals follow the Basis library", async () => {
  assert.deepEqual(
    await values("1.0 / 0.0", "~1.0 / 0.0", "0.0 / 0.0", "1e22", "0.1 + 0.2", "100.0", "1e~7"),
    ["inf", "~inf", "nan", "1E22", "0.3", "100.0", "1E~7"],
  );
  assert.deepEqual(
    await values("0.0 / 0.0 >= 1.0", "Real.== (0.0 / 0.0, 0.0 / 0.0)", "round 2.5", "trunc ~2.7"),
    ["false", "false", "2", "~2"],
  );
});

await check("the Basis library", async () => {
  assert.deepEqual(
    await values(
      "Int.abs ~3",
      'Int.fromString " ~42x"',
      "Int.quot (~7, 2)",
      "Int.rem (~7, 2)",
      "Int.fmt StringCvt.HEX 255",
      "Real.fmt (StringCvt.FIX (SOME 2)) 3.14159",
      'Real.fromString "1.5e3"',
      'ListPair.zip ([1, 2, 3], ["a", "b"])',
      'Bool.fromString "true"',
      "Word.toString (Word.andb (0wxff, 0wx3c))",
      "0w1 - 0w2",
      'String.fromString "a\\\\tb\\\\065\\\\q"',
      '(String.fromString "\\\\q", Char.fromString "\\\\nx", Char.fromString "")',
      "(Int.quot (~1073741824, ~1) handle Overflow => 0, ~1073741824 div ~1 handle Overflow => 0)",
      "(Int.rem (~1073741824, ~1), Int.rem (7, ~2), Int.quot (7, ~2))",
    ),
    [
      "3",
      "SOME ~42",
      "~3",
      "~1",
      '"FF"',
      '"3.14"',
      "SOME 1500.0",
      '[(1, "a"), (2, "b")]',
      "SOME true",
      '"3C"',
      "0wx7FFFFFFF",
      'SOME "a\\tbA"',
      '(NONE, SOME #"\\n", NONE)',
      "(0, 0)",
      "(0, 1, ~3)",
    ],
  );
  const { out, err } = await run(
    'val () = (TextIO.output (TextIO.stdOut, "a\\n"); TextIO.output (TextIO.stdErr, "b\\n"))\n',
  );
  assert.deepEqual([out, err], ["a\n", "b\n"]);
});

await check("each run reads its own input, from its start to its end", async () => {
  const shown = async (stdin: string | undefined, ...expressions: string[]) =>
    (
      await run(expressions.map((e) => `val it = TextIO.${e} TextIO.stdIn\n`).join(""), { stdin })
    ).out
      .trimEnd()
      .split("\n")
      .map((line) => line.replace(/^val it = (.*) : .*$/, "$1"));
  assert.deepEqual(
    await shown(
      "one\ntwo",
      "inputLine",
      "lookahead",
      "input1",
      "inputLine",
      "endOfStream",
      "inputLine",
    ),
    ['SOME "one\\n"', 'SOME #"t"', 'SOME #"t"', 'SOME "wo\\n"', "true", "NONE"],
  );
  assert.deepEqual(await shown("é\n\nx", "endOfStream", "inputAll", "inputAll", "input1"), [
    "false",
    '"é\\n\\nx"',
    '""',
    "NONE",
  ]);
  assert.deepEqual(await shown("a line\nand the rest", "inputLine"), ['SOME "a line\\n"']);
  assert.deepEqual(await shown("", "endOfStream", "inputLine"), ["true", "NONE"]);
});

await check("an error is marked on its expression, in plain words", async () => {
  const [found] = (await run("fun area r =\n  let\n    val x = r ^ 2\n  in x end\n")).diagnostics;
  assert.deepEqual(found?.range, {
    start: { line: 2, character: 12 },
    end: { line: 2, character: 17 },
  });
  const message = async (text: string) => (await run(text)).diagnostics[0]?.message;
  assert.equal(
    await message("val n = 9999999999\n"),
    "9999999999 does not fit in an int of 31 bits.",
  );
  assert.equal(
    await message("val w = 0wx7FFFFFFF\n"),
    "0wx7FFFFFFF is too large: a word constant goes up to 0wx3FFFFFFF here.",
  );
  assert.match((await message("type int = string\n")) ?? "", /^A type abbreviation cannot/);
  for (const unfinished of ["val x = let val y = 1 in y\n", "structure S = struct val a = 1\n"])
    assert.equal(
      await message(unfinished),
      "Unexpected end of the program (The declaration is incomplete: more input is expected).",
    );
});

await check("a recursion without an end", async () => {
  const start = performance.now();
  const { status, out, err } = await run(
    'fun f n = 1 + f (n + 1)\nval n = (print "before\\n"; f 0)\n',
  );
  assert.equal(status, "error");
  assert.match(out, /before\n$/);
  assert.equal(err, "uncaught exception: stack overflow\n");
  assert.ok(performance.now() - start < 15_000);
  assert.deepEqual(await values("foldr (op +) 0 (List.tabulate (10000, fn n => n))"), ["49995000"]);
});

end();
