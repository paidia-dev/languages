/**
 * Checks of the built package that the conformance kit does not make: the messages at their places, also
 * those of a file beside the code, the page's colours and a diagram's own, the places of its shapes, the
 * boards, the layouts, and what the editor asks for. Run by the `d2-behaviour` check:
 *
 *   node languages/d2/behaviour.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { startPackage } from "@paidia/core/conformance";
import { type Item, itemsToText, offsetAt, type Range } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");
const pkg = await startPackage(dir);

const cutOf =
  (text: string) =>
  ({ start, end }: Range) =>
    text.slice(offsetAt(text, start), offsetAt(text, end));

/** What is underlined; a warning begins with a question mark. */
async function doubts(text: string, beside: Record<string, string> = {}): Promise<string[]> {
  const files = Object.entries(beside).map(([name, text]) => ({ name, text }));
  const context = { firstLine: 0, codeStart: 0, afterLength: 0, files };
  const found = await pkg.diagnostics(pkg.open(text, { context }));
  return found.map((d) => `${d.severity === 2 ? "? " : ""}${cutOf(text)(d.range)}: ${d.message}`);
}

/** The drawing; `parts` has the label of each shape's area and what it leads to in the text. */
async function draw(text: string, layout = "dagre") {
  const { status, items } = await pkg.produce({
    ...{ output: "drawing", trigger: "run", textDocument: { uri: pkg.open(text) } },
    options: { layout },
  });
  const [item] = items;
  const drawn =
    item?.kind === "application/vnd.playground.trace+json"
      ? (item.data as { steps: { items: Item[] }[] }).steps.flatMap((s) => s.items)
      : items;
  const svg = drawn.map(({ data }) => String(data)).join("\n");
  const areas = drawn.flatMap((picture) => picture.areas ?? []);
  const parts = areas.map(({ label, ranges }) => [label, ...ranges.map(cutOf(text))]);
  return { status, svg, text: itemsToText(items), areas, parts };
}

try {
  // The source whose licences the package carries is that of the module.
  const { serverInfo } = pkg.initialized as { serverInfo?: { version?: string } };
  assert.equal(serverInfo?.version?.replace(/^v?/, "D2 "), pkg.manifest.version);

  assert.deepEqual(await doubts("🎉 a: {shape: foo}"), ['foo: unknown shape "foo"']);
  const [old = ""] = await doubts("shape: sequence-diagram\na -> b");
  assert.match(old, /^\? sequence-diagram: .*deprecated/);
  assert.deepEqual(await doubts("a: @b", { "b.d2": "shape: circle" }), []);
  assert.deepEqual(await doubts("# @b\na: @b", { "b.d2": "x\nshape: foo" }), [
    'b: b.d2:2: unknown shape "foo"',
  ]);

  // The page's colours, unless the diagram has its own or another theme.
  const table = "t: {shape: sql-table; id: int}\nt -> x: {shape: |md *y* |}";
  const plain = await draw(table.replace(": {shape: |md *y* |}", ""));
  const [, sheet = ""] = /<style>([\s\S]*?)<\/style>/.exec(plain.svg) ?? [];
  assert.doesNotMatch(sheet, /#[0-9A-F]{6}\b/);
  assert.match(sheet, /\.fill-N1\{fill:currentColor\}/);
  assert.match(plain.svg, /^<svg text-rendering="geometricPrecision" /);
  for (const own of ["a.style.fill: red", "vars: {d2-config: {theme: 200}}\na"])
    assert.doesNotMatch((await draw(own)).svg, /currentColor|var\(/);

  // Each shape leads to all places that name it, and lies where D2 has drawn it.
  const named = await draw('a: One {\n  b: "🎉 B"\n}\nx -> a.b\n"ü & <é>": y\nx.shape: circle');
  assert.deepEqual(named.parts, [
    ["a: One", "a", "a"],
    ["a.b: 🎉 B", "b", "b"],
    ["x", "x", "x"],
    ['"ü & <é>": y', '"ü & <é>"'],
  ]);
  const [, left = 0, top = 0] = /<svg class=.*? viewBox="(\S+) (\S+)/.exec(named.svg) ?? [];
  const [, x = 0, y = 0, width = 0, height = 0] =
    /<rect x="(\S+)" y="(\S+)" width="(\S+)" height="(\S+)" rx/.exec(named.svg) ?? [];
  assert.deepEqual(named.areas[0]?.box, [
    Number(x) - Number(left),
    Number(y) - Number(top),
    Number(width),
    Number(height),
  ]);

  // A tooltip of the author's is part of what a shape is called.
  const tips = await draw("x: {tooltip: The first}\ny: Why {tooltip: The last}");
  assert.deepEqual(
    tips.parts.map(([label]) => label),
    ["x: The first", "y: Why: The last"],
  );
  assert.match(tips.text, /\nx: The first\ny: Why: The last/);

  // The boards, each with the places of its shapes; one that is empty is left out.
  const boards = await draw(
    "a\nlayers: {in: {b; steps: {\n1: {c}}}; none: {}}\nscenarios: {other: {a.style.fill: red}}",
  );
  assert.deepEqual(boards.text.match(/^Step.*/gm), [
    "Step 1 of 4",
    "Step 2 of 4: in",
    "Step 3 of 4: in / 1",
    "Step 4 of 4: other",
  ]);
  // What a step or a scenario takes over from the board before leads there too.
  assert.deepEqual(boards.parts, [
    ["a", "a"],
    ["b", "b"],
    ["b", "b"],
    ["c", "c"],
    ["a", "a", "a"],
  ]);

  // The layouts differ. The text's own holds as long as the reader has chosen none.
  const RING = "a -> b -> c -> a -> d";
  const lines = async (text: string, layout: string) =>
    [...(await draw(text, layout)).svg.matchAll(/ d="(M [^"]*)"/g)].map(([, d]) => d).join();
  const all = await Promise.all(["dagre", "elk", "tala"].map((layout) => lines(RING, layout)));
  assert.equal(new Set(all).size, 3);
  const chosen = `vars: {d2-config: {layout-engine: elk}}\n${RING}`;
  assert.equal(await lines(chosen, "dagre"), all[1]);
  assert.equal(await lines(chosen, "tala"), all[2]);
  const unknown = await draw("vars: {d2-config: {layout-engine: x}}\na");
  assert.match(unknown.text, /layout option 'x'/);

  // What the editor asks for.
  const ask = (text: string, method: string, character = 0) =>
    pkg.request(`textDocument/${method}`, {
      ...{ textDocument: { uri: pkg.open(text) }, position: { line: 0, character } },
      ...{ options: { tabSize: 2, insertSpaces: true }, context: { includeDeclaration: true } },
    });
  const [edit] = (await ask("a->b:c", "formatting")) as { newText: string }[];
  assert.equal(edit?.newText, "a -> b: c\n");
  assert.deepEqual(await ask("a: {", "formatting"), []);
  const text = "🎉; a -> b; b.c; x.b";
  const found = (await ask(text, "documentHighlight", 9)) as { range: Range }[];
  assert.deepEqual(
    found.map(({ range }) => [cutOf(text)(range), range.start.character]),
    [
      ["b", 9],
      ["b", 12],
    ],
  );
  assert.deepEqual(await ask("a: {", "documentHighlight"), []);
  console.log("messages, colours, the shapes, boards, layouts and the editor's requests hold");
} finally {
  await pkg.close();
}
