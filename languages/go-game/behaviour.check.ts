/**
 * Checks of the built package that the conformance kit does not make: each doubtful move and each
 * fault of the text with its place, the board at the cursor, the steps with their places, marks,
 * diagrams, and the size of a long game. Run by the `go-game-behaviour` check:
 *
 *   node languages/go-game/behaviour.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { hoverText, startPackage } from "@paidia/core/conformance";
import {
  itemsToText,
  MAX_TRACE_LENGTH,
  offsetAt,
  positionAt,
  type Range,
  type Trace,
} from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");
const pkg = await startPackage(dir);

const cut = (text: string, range: Range) =>
  text.slice(offsetAt(text, range.start), offsetAt(text, range.end));

/** What is underlined, with the start of the reason; a warning begins with a question mark. */
async function doubts(text: string): Promise<[string, string][]> {
  const found = await pkg.diagnostics(pkg.open(text));
  return found.map(({ range, message, severity }) => [
    `${severity === 2 ? "? " : ""}${cut(text, range)}`,
    message,
  ]);
}

/** An output's items; the cursor stands where the text has a `^`, else there is none. */
async function produce(output: string, marked: string) {
  const at = marked.indexOf("^");
  const text = marked.replace("^", "");
  const caret = positionAt(text, at);
  const { status, items } = await pkg.produce({
    ...{ output, trigger: "run", textDocument: { uri: pkg.open(text) } },
    ...(at >= 0 && { range: { start: caret, end: caret } }),
  });
  const of = (kind: string) => items.filter((item) => item.kind === kind).map(({ data }) => data);
  return {
    ...{ status, text: itemsToText(items) },
    svg: String(of("image/svg+xml")[0]),
    words: of("text/plain").join("\n"),
    steps: (of("application/vnd.playground.trace+json")[0] as Trace | undefined)?.steps ?? [],
  };
}

function matches(got: [string, string][], want: [string, RegExp][]) {
  assert.deepEqual(
    got.map(([place]) => place),
    want.map(([place]) => place),
  );
  for (const [i, [, message]] of got.entries()) assert.match(message, want[i]?.[1] ?? /^$/);
}

const KO = "(;SZ[9]AB[dc][cd][de]AW[ec][fd][ee][dd];B[ed]";
try {
  // Moves that the rules forbid, or that look like a slip.
  matches(await doubts("(;SZ[9];B[ee];W[ee])"), [["W[ee]", /already a stone on E5/]]);
  matches(await doubts(`${KO};W[dd])`), [["W[dd]", /ko: White may not take back on D6/]]);
  matches(await doubts(`${KO};W[aa];B[ii];W[dd])`), []);
  matches(await doubts(`${KO};W[dd]KO[])`), []);
  matches(await doubts("(;SZ[9]AW[ab][ba];B[aa])"), [["? B[aa]", /on A9 takes nothing/]]);
  matches(await doubts("(;SZ[9];B[aa];B[bb])"), [["? B[bb]", /twice in a row.* W\[\]/]]);
  matches(await doubts("(;SZ[9];B[aa];W[];B[bb];W[tt];B[cc])"), []);
  matches(await doubts("(;SZ[9];B[jj];W[aa]TR[zz])"), [
    ["B[jj]", /\[jj\] is no point/],
    ["TR[zz]", /\[zz\] is no point/],
  ]);
  matches(await doubts("(;SZ[99];B[aa])"), [["SZ[99]", /1 to 52 lines/]]);

  // Faults of the text.
  matches(await doubts("(;SZ[9];B[aa]"), [["(", /no \) that closes it/]]);
  matches(await doubts("(;SZ[9];B[aa]))"), [[")", /closes nothing/]]);
  matches(await doubts("(;SZ[9];B[aa];W[bb)"), [
    ["[", /no \] that closes it/],
    ["(", /no \)/],
  ]);
  matches(await doubts("(;SZ[9];B;W[aa])"), [["B", /needs a value/]]);
  matches(await doubts("a game of Go"), [["a", /begins with \(;/]]);
  const row = "$$ | . . . |\n";
  matches(await doubts(`$$ A title\n${row}  $$ | . X |\n${row}`), [["|", /point .* should stand/]]);
  matches(await doubts(row), [["$$ | . . . |", /first line of a diagram/]]);

  // The board at the cursor: before the text, inside of a move, in a variation, after the game.
  const TREE = "(;SZ[9];B[aa](;W[bb];B[cc]C[Good.])(;W[dd]))";
  const at = async (text: string) => (await produce("position", text)).words.split("\n")[0];
  assert.equal(await at(TREE), "Black 3 at C7.");
  assert.equal(await at(`^${TREE}`), "Black 3 at C7.");
  assert.equal(await at(`${TREE}^`), "Black 3 at C7.");
  assert.equal(await at(TREE.replace("[bb", "[b^b")), "White 2 at B8.");
  assert.equal(await at(TREE.replace("[dd]", "[dd]^")), "White 2 at D6.");
  assert.equal(await at(`${TREE}\n(;SZ[9];B[ee]^)`), "Black 1 at E5.");
  assert.equal(await at(`${KO}^)`), "Black 1 at E6 takes 1 stone. Black has taken 1 stone.");

  // Whose turn it is: always in the picture's name, and below it where the ring on the last stone does not tell it.
  assert.match(
    (await produce("position", TREE)).svg,
    /<title>[^<]* Black 3 at C7\. White is next\.</,
  );
  assert.equal(await at("(;SZ[9]AB[aa]^;W[bb])"), "White is next.");
  assert.equal(await at("(;SZ[9]AB[aa]PL[B]^)"), "Black is next.");
  assert.equal(await at("(;SZ[9];B[aa]^;B[bb])"), "Black 1 at A9. Black is next.");
  assert.equal(await at("(;SZ[9])"), "");

  // A step for each position, with its place in the text.
  const { steps } = await produce("game", TREE);
  assert.deepEqual(
    steps.map(({ title, range }) => [title, range && cut(TREE, range)]),
    [
      ["Start", ";SZ[9]"],
      ["Black 1 at A9", ";B[aa]"],
      ["White 2 at B8", ";W[bb]"],
      ["Black 3 at C7", ";B[cc]C[Good.]"],
      ["Variation 1: White 2 at D6", ";W[dd]"],
    ],
  );
  assert.match((await produce("moves", TREE)).text, /^Variation 1\t2\tWhite\tD6\tdd/m);

  // Marks, labels, arrows; a text that is no markup.
  const marks = await produce("position", "(;SZ[9]AB[aa]TR[aa]SQ[bb]LB[cc:<b>]AR[dd:gg])");
  for (const part of ["m0-3.2", "m-2.3-2.3", "&lt;b&gt;", "marker-end"])
    assert.ok(marks.svg.includes(part), part);

  // A diagram: stones in the order of their numbers (0 is the tenth), a side without an edge gives
  // liberties, a capture on the way, and the cursor on a stone.
  const DIAGRAM = "$$B Black takes\n$$  ---------\n$$ | O X . .\n$$ | 1 2 0 .\n$$ | . . . .\n";
  matches(await doubts(DIAGRAM), []);
  assert.deepEqual(
    (await produce("game", DIAGRAM)).steps.map(({ title }) => title),
    ["Start", "Black 1 takes 1 stone", "White 2", "White 10"],
  );
  assert.equal(await at(DIAGRAM), "Black takes");
  assert.equal(
    await at(DIAGRAM.replace("1 2", "1^ 2")),
    "Black 1 takes 1 stone. Black has taken 1 stone.",
  );
  matches(await doubts("$$B\n$$  -----\n$$ | O 1 O |\n$$ | . O . |\n"), [
    ["? 1", /has no liberty/],
  ]);

  // The colour in the header has the first move, whatever number that has.
  const later = "$$Wm20\n$$ | 1 2 . |\n$$ | . . . |\n";
  assert.deepEqual(
    (await produce("game", later)).steps.map(({ title }) => title),
    ["Start", "White 20", "Black 21"],
  );

  // A diagram that a comment quotes does not make the game one; variations end at some depth.
  const quoting = "(;SZ[9]C[So:\n$$ | . X |\n];B[ee])";
  matches(await doubts(quoting), []);
  assert.equal(await at(quoting), "Black 1 at E5.");
  matches(await doubts("(;".repeat(5000)), [["(", /depth of 1000/]]);

  // What the pointer is on, in words.
  const hover = (await pkg.request("textDocument/hover", {
    textDocument: { uri: pkg.open("(;SZ[19];B[pd]TR[dd])") },
    position: { line: 0, character: 14 },
  })) as { contents: unknown };
  assert.match(hoverText(hover.contents), /triangle.*D16/s);

  // A long game fits what a page takes: 300 moves, each a step.
  const letters = "abcdefghijklmnopqrs";
  const moves = Array.from({ length: 300 }, (_, i) => {
    const [x, y] = [Math.floor(i / 19), i % 19];
    return `;${i % 2 ? "W" : "B"}[${letters[x]}${letters[y]}]`;
  });
  const long = (await produce("game", `(;SZ[19]${moves.join("")})`)).steps;
  assert.equal(long.length, 301);
  assert.ok(JSON.stringify(long).length < MAX_TRACE_LENGTH / 2);
  assert.match(
    (await produce("moves", `(;SZ[19]${moves.join("").repeat(4)})`)).words,
    /first 1,000 of 1,200/,
  );
  console.log("the game's rules, places, diagrams and sizes hold");
} finally {
  await pkg.close();
}
