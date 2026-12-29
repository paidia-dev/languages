/**
 * Checks of the built package that the conformance kit does not make: the board at a cursor, what a
 * board shows, variations, several games, positions, the words of each error, and the fixes. Run under
 * Node.js, in the world the sandbox frame gives a worker, by the `chess-behaviour` check:
 *
 *   node languages/chess/behaviour.check.ts <package-dir>
 */
import { isDeepStrictEqual } from "node:util";
import { startPackage } from "@paidia/core/conformance";
import type { Item } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

let failed = 0;
function expect(name: string, got: unknown, want: unknown) {
  const same = want instanceof RegExp ? want.test(String(got)) : isDeepStrictEqual(got, want);
  if (same) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${JSON.stringify(got)}, wanted ${want}`);
  }
}

const pkg = await startPackage(dir, { variant: 0 });

/** The place of `word` in `text`, which has it once, `by` characters further. */
function place(text: string, word: string, by = 0) {
  const lines = text.slice(0, text.indexOf(word) + by).split("\n");
  return { line: lines.length - 1, character: lines.at(-1)?.length ?? 0 };
}
/** An output's items, by a cursor just after `word` or by none. */
async function items(text: string, output: string, word?: string): Promise<Item[]> {
  const uri = pkg.open(text);
  const at = word === undefined ? undefined : place(text, word, word.length);
  const range = at ? { range: { start: at, end: at } } : {};
  const document = { textDocument: { uri }, output, trigger: "run" as const };
  return (await pkg.produce({ ...document, ...range })).items;
}
/** What an output's first item holds. */
const data = async <T>(text: string, output: string) => (await items(text, output))[0]?.data as T;
/** The words and the drawing of the position at a cursor. */
async function position(text: string, word?: string) {
  const all = await items(text, "position", word);
  const board = all.find((i) => i.kind === "image/svg+xml");
  return {
    said: all.find((i) => i.kind === "text/plain")?.data as string,
    svg: (board?.data ?? "") as string,
    source: board?.source,
  };
}
const SCHOLAR =
  "1. e4 e5 2. Qh5 Nc6 {defends e5} 3. Bc4 Nf6 $4 ({Better:} 3... g6 4. Qf3) 4. Qxf7# 1-0\n";
const SHOWS_MATE = /4\. Qxf7#: White's queen .* takes the pawn\. Checkmate: White wins\.\n$/;

expect("with no cursor, the end of the game", (await position(SCHOLAR)).said, SHOWS_MATE);
const defended = await position(SCHOLAR, "Nc6 {def");
expect(
  "in a comment, the move that it is about",
  defended.said,
  "2... Nc6: Black's knight goes from b8 to c6.\ndefends e5\n",
);
expect("a board is linked to its move", defended.source, {
  start: place(SCHOLAR, "Nc6"),
  end: place(SCHOLAR, "Nc6", 3),
});
expect(
  "in a variation, its own position, with the comment before it",
  (await position(SCHOLAR, "3... g6")).said,
  "Variation 3... g6: Black's pawn goes from g7 to g6.\nBetter:\n",
);
expect("after it, the main line", (await position(SCHOLAR, "4. Qf3)")).said, /^3\.\.\. Nf6\?\?: /);

const mate = (await position(SCHOLAR)).svg;
expect("the captured pawn, and the sign of mate", mate, /href='#p' transform.*>#<\/text>/);
const passed = "1. e4 Nf6 2. e5 d5 3. exd6 *\n";
expect(
  "a pawn taken in passing, on the square where it stood",
  (await position(passed)).svg,
  /href='#p' transform='translate\(179 135\)/,
);
expect(
  "marks, and a board that Black sees",
  (await position('[Orientation "black"]\n1. e4 {[%csl Ge4][%cal Rd1h5]} *\n')).svg,
  /<circle cx='175\.5' cy='157\.5' r='20'.*rotate\(135\).*>h<\/text><text x='8' y='26\.5'>1</,
);

const { steps } = await data<{ steps: { title: string; items: Item[] }[] }>(SCHOLAR, "game");
expect(
  "every step has its board, the variations last",
  steps.map((step) => `${step.title} ${step.items.length}`),
  [
    ...["Start 2", "1. e4 2", "1... e5 2", "2. Qh5 2", "2... Nc6 2", "3. Bc4 2", "3... Nf6?? 2"],
    ...["4. Qxf7# 2", "Variation 3... g6 2", "Variation 4. Qf3 2"],
  ],
);
const two = '[White "A"]\n[Black "B"]\n\n1. e4 *\n\n[Event "C"]\n\n1. d4 *\n';
expect(
  "two games, each with its players",
  (await position(two, "[Event")).said,
  /^Game 2, Start: /,
);
const { rows } = await data<{ rows: string[][] }>(two, "moves");
expect(
  "two games in the table",
  rows.map(([move]) => move),
  ["Game 1, 1. e4", "Game 2, 1. d4"],
);

/** What the editor says, each as `<text at its place>: <message>`. */
async function told(text: string): Promise<string[]> {
  const found = await pkg.diagnostics(pkg.open(text));
  return found.map(({ range, message }) => {
    const line = text.split("\n")[range.start.line] ?? "";
    return `${line.slice(range.start.character, range.end.character)}: ${message}`;
  });
}
const CHECKED = "1. e4 e5 2. Qh5 Nc6 3. Qxf7+";
for (const [text, ...messages] of [
  [SCHOLAR],
  ["1. e4 e5 2. Nf5 Nc6 3. Bc4", "Nf5: No white knight can go to f5."],
  [`${CHECKED} a6`, "a6: No black pawn can go to a6. Black is in check."],
  ["1. e4 e5 2. O-O", "O-O: White cannot castle on this side here."],
  ["1. d4 d5 2. Nf3 Nf6 3. Nd2", "Nd2: Here a knight's move to d2 is written Nfd2 or Nbd2."],
  ["1. e4 e5 2. Kd3", "Kd3: The white king cannot go to d3."],
  ["1. e4 hello", "hello: “hello” is not a move."],
  ["1. f3 e5 2. g4 Qh4# 3. a3", "a3: The game is over before this move. Checkmate: Black wins."],
  [
    "1. e4 (1. Nf5) e5 2. Ke3",
    "Nf5: No white knight can go to f5.",
    "Ke3: The white king cannot go to e3.",
  ],
  ["1. e4 (1. d4 d5", "(: This variation has no closing parenthesis."],
  // The result of a game that a variation quotes does not end the one around it.
  ["1. e4 e5 (1... c5 2. Nf3 1-0) 2. Nf3 0-1"],
  ["1. Nf5 (1. e4 e5) e5", "Nf5: No white knight can go to f5."],
  ["1. e4 ) e5", "): No variation is open here."],
  ["1. e4 {so", "{: This comment has no closing brace."],
  ["2. e4", "2.: The next move is number 1."],
  ["1. f3 e5 2. g4 Qh4# 1-0", "1-0: The result is 0-1. Checkmate: Black wins."],
  ["8/8/8/8/8/8/8/K7 w - - 0 1", /^8\/8.*: This is no position in FEN: .*king/],
  [
    "[White Morphy]\n1. e4",
    '[White Morphy]: A tag is a name and a text in quotes: [White "Morphy"]',
  ],
] as const) {
  const [pattern] = messages;
  const got = await told(text);
  if (pattern instanceof RegExp) expect(text, got, pattern);
  else expect(text, got, messages);
}

expect(
  "a text whose position is none",
  (await position("8/8/8/8/8/8/8/K7 w - - 0 1")).said,
  "Start: The text gives no position.\n",
);

const shuffle = Array.from({ length: 600 }, () => "Nf3 Nf6 Ng1 Ng8").join(" ");
const { rows: listed } = await data<{ rows: unknown[] }>(shuffle, "moves");
expect("a table has a thousand rows", listed.length, 1000);
const [, rest] = await items(shuffle, "moves");
expect("and says how many there are", rest?.data, "The table has the first 1,000 of 2,400.\n");

const loose = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. 0-0 Nf6 5. Bxf7 *\n";
const uri = pkg.open(loose);
expect("a move written in another way is only told of", await told(loose), [
  "0-0: Standard notation writes this move as O-O.",
  "Bxf7: Standard notation writes this move as Bxf7+.",
]);
const end = place(loose, "Bxf7", 4);
expect(
  "and mended",
  await pkg.request("textDocument/codeAction", {
    textDocument: { uri },
    range: { start: end, end },
    context: { diagnostics: [] },
  }),
  [
    {
      title: "Write Bxf7+",
      kind: "quickfix",
      edit: {
        changes: { [uri]: [{ range: { start: place(loose, "Bxf7"), end }, newText: "Bxf7+" }] },
      },
    },
  ],
);
const misnumbered = pkg.open("1. e4 5. e5 *");
const [mended] = (await pkg.request("textDocument/codeAction", {
  textDocument: { uri: misnumbered },
  range: { start: { line: 0, character: 6 }, end: { line: 0, character: 6 } },
  context: { diagnostics: [] },
})) as { title: string }[];
expect("so is a wrong number, by whose turn it is", mended?.title, "Write 1...");

/** The text with the numbers that the editor shows in it. */
async function numbered(text: string): Promise<string> {
  const hints = (await pkg.request("textDocument/inlayHint", {
    textDocument: { uri: pkg.open(text) },
    range: { start: { line: 0, character: 0 }, end: place(text, "", text.length) },
  })) as { position: { line: number; character: number }; label: string }[];
  const lines = text.split("\n");
  for (const { position, label } of hints.toReversed()) {
    const line = lines[position.line] ?? "";
    lines[position.line] =
      `${line.slice(0, position.character)}<${label}>${line.slice(position.character)}`;
  }
  return lines.join("\n");
}
const bare = "e4 e5\n\n; a comment\n% for a program\nNf3 Nc6 *\n";
expect("a text without numbers is read", await told(bare), []);
expect("to its end", (await position(bare)).said, /^2\.\.\. Nc6: /);
expect(
  "and shows them",
  await numbered(bare),
  "<1.>e4 e5\n\n; a comment\n% for a program\n<2.>Nf3 Nc6 *\n",
);
expect(
  "Black's too, where standard notation writes it, and none after an error",
  await numbered("e4 $1 e5 (c5 Nf3) 2. d4 {why} exd4 Qxd4 Ke3 Nc6"),
  "<1.>e4 $1 e5 (<1...>c5 <2.>Nf3) 2. d4 {why} <2...>exd4 <3.>Qxd4 Ke3 Nc6",
);

const hover = async (text: string, word: string) =>
  JSON.stringify(
    await pkg.request("textDocument/hover", {
      textDocument: { uri: pkg.open(text) },
      position: place(text, word),
    }),
  );
const offered = async (text: string) => {
  const end = place(text, "", text.length);
  const document = { textDocument: { uri: pkg.open(text) }, position: end };
  return ((await pkg.request("textDocument/completion", document)) as unknown[]).length;
};
expect("moves are offered after a number", await offered("1. e4 e5 2."), 29);
expect("but not before its dot", await offered("1. e4 e5 2"), 0);
expect("a sign explained", await hover(SCHOLAR, "$4"), /A blunder\./);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
process.exit(0);
