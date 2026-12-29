/**
 * Checks of the built package that the conformance kit does not make: each message at its place, the
 * page's colours and a graph's own, the places of the drawing's parts, the layouts, the words of a
 * picture, the fixes and the new name of a node. Run by the `dot-behaviour` check:
 *
 *   node languages/dot/behaviour.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { startPackage } from "@paidia/core/conformance";
import { itemsToText, offsetAt, type Range } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");
const pkg = await startPackage(dir);

const cutOf =
  (text: string) =>
  ({ start, end }: Range) =>
    text.slice(offsetAt(text, start), offsetAt(text, end));

/** What is underlined, with the start of the reason; a warning begins with a question mark. */
async function doubts(text: string, want: [string, RegExp][], engine = "dot"): Promise<void> {
  const settings = { drawing: { options: { engine } } };
  const context = { firstLine: 0, codeStart: 0, afterLength: 0, files: [], settings };
  const found = await pkg.diagnostics(pkg.open(text, { context }));
  assert.deepEqual(
    found.map(({ range, severity }) => `${severity === 2 ? "? " : ""}${cutOf(text)(range)}`),
    want.map(([place]) => place),
  );
  for (const [i, { message }] of found.entries()) assert.match(message, want[i]?.[1] ?? /^$/);
}

/** The drawing; `parts` has the label of each area, its box, and what it leads to in the text. */
async function draw(text: string, engine?: string) {
  const { status, items } = await pkg.produce({
    ...{ output: "drawing", trigger: "run", textDocument: { uri: pkg.open(text) } },
    ...(engine && { options: { engine } }),
  });
  const picture = items.find(({ kind }) => kind === "image/svg+xml");
  const parts = (picture?.areas ?? []).map(({ label, box, ranges }) => ({
    label,
    box: box.map(Math.round),
    places: ranges.map(cutOf(text)),
  }));
  return { status, svg: String(picture?.data ?? ""), text: itemsToText(items), parts };
}

try {
  // The notation, by the language service; Graphviz's own words for it are left out.
  await doubts("digraph { a -> }", [["}", /Expected identifier/]]);
  await doubts("graph { a -> b }", [["->", /use "--" in undirected graph/]]);
  await doubts('digraph { a [label="x] }', [
    ['"', /Unterminated string/],
    ["", /found end of file/],
  ]);
  // What Graphviz finds as it draws, not at the same word in a comment or inside of another.
  await doubts("digraph { a [shape=foo] }", [["? foo", /Unknown shape/]]);
  await doubts("// blu\ndigraph { blueblu; a [color=blu] }", [["? blu", /not a known color/]]);
  await doubts('digraph { a [URL="http://foo.org"]; b [color=foo] }', [
    ["? foo", /not a known color/],
  ]);
  await doubts("digraph { a -> b:q }", [["? q", /port q unrecognized/]]);
  // In the layout that the reader chose: neato alone asks how long an edge is.
  const LONG = "graph { a -- b [len=far] }";
  await doubts(LONG, []);
  await doubts(LONG, [["? far", /bad edge len "far" in/]], "neato");
  await doubts("digraph { a -> b [arrowhead=foo] }", [["? foo", /Arrow type "foo" unknown/]]);
  await doubts("digraph { a [style=foo] }", [["? foo", /unsupported style/]]);
  await doubts('digraph { a [image="x.png"] }', [["? x.png", /No or improper image/]]);
  await doubts("digraph { layout=foo; a }", [["foo", /Use one of: circo dot/]]);
  await doubts("digraph {\n  a [label=<<b>x</i>>]\n}", [
    ["x</i>", /mismatched tag.*\n.*\nin label/],
  ]);
  await doubts('digraph { "Grüße, 世界" }', []);

  // Without colours of its own a graph has the page's; with them it stays, on white.
  const plain = await draw("digraph { a [style=filled]; b [style=filled, fillcolor=white] }");
  assert.doesNotMatch(plain.svg, /"(?:black|white|lightgrey)"/);
  assert.match(plain.svg, /^<svg fill="currentColor"[^>]*><title>/);
  const own = await draw("digraph { a [color=red]; b }");
  assert.match(own.svg, /<rect width="100%" height="100%" fill="#fff"\/>/);
  assert.match(own.svg, /stroke="red"[\s\S]*stroke="black"/);
  assert.doesNotMatch(own.svg, /currentColor|var\(/);

  // The parts of the drawing: a cluster by its name, a node by its own statement, without the semicolon, and each edge.
  const { parts } = await draw(
    'digraph {\n "🎉 a" -> b\n subgraph cluster_x { label=X; b [label="B\\nb"] ; }\n c [style=invis]\n {"🎉 a"; b}\n}',
  );
  assert.deepEqual(
    parts.map(({ label, places }) => [label, places]),
    [
      ["cluster_x: X", ["cluster_x"]],
      ["🎉 a", ['"🎉 a"', '"🎉 a"']],
      ["b: B b", ['b [label="B\\nb"]', "b", "b"]],
    ],
  );
  // A tooltip of the author's is part of what a node is called; the others have none by it.
  const tips = await draw('digraph { a [tooltip="the\\nfirst"]; b [label=B, tooltip=" "] }');
  assert.deepEqual(
    tips.parts.map(({ label }) => label),
    ["a: the first", "b: B"],
  );
  assert.match(tips.text, /\na: the first\nb: B/);
  // Their boxes are where Graphviz has drawn, also in a drawing that was made smaller.
  for (const more of ["", 'size="1,1"', "dpi=200", "pad=1"]) {
    const one = await draw(`digraph { ${more}; a -> b }`);
    const [, scale, left, top] = /scale\((\S+) .*? translate\((\S+) (\S+)\)/.exec(one.svg) ?? [];
    const drawn = [...one.svg.matchAll(/ cx="(.*?)" cy="(.*?)" rx="(.*?)" ry="(.*?)"/g)].map(
      ([, ...numbers]) => {
        const [x = 0, y = 0, rx = 0, ry = 0] = numbers.map(Number);
        const box = [x - rx + Number(left), y - ry + Number(top), 2 * rx, 2 * ry];
        return box.map((side) => Math.round(side * Number(scale)));
      },
    );
    assert.deepEqual(
      one.parts.map(({ box }) => box),
      drawn,
    );
  }
  assert.deepEqual((await draw("digraph { rotate=90; a }")).parts, []);

  // The layouts place the nodes differently. The text's own choice wins, and the reader is told.
  const RING = "graph { a -- b -- c -- d -- e -- a }";
  const engines = ["dot", "neato", "fdp", "circo", "twopi"];
  const drawings = await Promise.all(engines.map(async (e) => (await draw(RING, e)).svg));
  assert.equal(new Set(drawings).size, engines.length);
  const chosen = await draw(RING.replace("{", "{ layout=circo;"), "neato");
  assert.match(chosen.text, /says layout=circo/);

  // The words: groups, labels, edges; markup in a label is text there.
  const words = await draw(
    'digraph { label="A <b> & c"; subgraph cluster_x { label=Group; a; b [label="two\\nlines"] } a -> b [label=go] }',
  );
  assert.match(words.svg, /<title>A &lt;b> &amp; c, a directed graph with 2 nodes and 1 edge</);
  assert.match(words.text, /\nGroup: a, b\nb: two lines\na -> b: go/);
  assert.equal((await draw("digraph {")).status, "error");

  // Fixes and a new name, as the page asks for them.
  const textDocument = { uri: pkg.open("digraph { a -- b; a -> c }") };
  const position = { line: 0, character: 12 };
  const actions = (await pkg.request("textDocument/codeAction", {
    textDocument,
    range: { start: position, end: position },
    context: { diagnostics: [] },
  })) as { title: string; edit?: object }[];
  assert.match(actions[0]?.title ?? "", /Change "--" to "->"/);
  assert.ok(actions.every(({ edit }) => edit));
  const renamed = (await pkg.request("textDocument/rename", {
    textDocument,
    position: { line: 0, character: 10 },
    newName: "one two",
  })) as { changes: Record<string, { newText: string }[]> };
  assert.deepEqual(
    renamed.changes[textDocument.uri]?.map(({ newText }) => newText),
    ['"one two"', '"one two"'],
  );
  console.log("messages, colours, the parts, layouts, words and edits hold");
} finally {
  await pkg.close();
}
