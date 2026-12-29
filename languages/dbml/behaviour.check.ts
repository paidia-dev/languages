/**
 * Checks of the built package that the conformance kit does not make: DBML's messages at their places and
 * the fixes for them, definition and uses, the lines and keys of the drawing, the places of its tables and
 * the SQL of each database. Run by the `dbml-behaviour` check:
 *
 *   node languages/dbml/behaviour.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { startPackage } from "@paidia/core/conformance";
import { itemsToText, offsetAt, type Range } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");
const pkg = await startPackage(dir);

const cut = (text: string, { start, end }: Range) =>
  text.slice(offsetAt(text, start), offsetAt(text, end));

/** What is underlined, with the start of the reason. */
async function doubts(text: string, want: [string, RegExp][]): Promise<void> {
  const found = await pkg.diagnostics(pkg.open(text));
  assert.deepEqual(
    found.map(({ range }) => cut(text, range)),
    want.map(([place]) => place),
  );
  for (const [i, { message }] of found.entries()) assert.match(message, want[i]?.[1] ?? /^$/);
}

/** An output; `parts` has what the reader is told at each table, and what it leads to in the text. */
async function produce(output: string, text: string, options = {}) {
  const textDocument = { uri: pkg.open(text) };
  const { status, items } = await pkg.produce({ output, trigger: "run", textDocument, options });
  const picture = items.find(({ kind }) => kind === "image/svg+xml");
  const parts = (picture?.areas ?? []).map(({ label, ranges }) => [
    label,
    ...ranges.map((range) => cut(text, range)),
  ]);
  return { status, svg: String(picture?.data ?? ""), text: itemsToText(items), parts };
}

const TWO = "Table a {\n  id int [pk]\n}\nTable b {\n  of int [not null, ref: ?> a.id]\n}";

try {
  // Messages stand in the order of the text.
  await doubts("Table a {\n  id int [ref: > b.id]\n  x\n}", [
    ["b", /Table 'b' does not exist/],
    ["x", /column must have a type/],
  ]);
  await doubts(TWO, []);
  // A hint has a reason, and fixes that make edits at their places.
  const hinted = TWO.replace("not null, ", "");
  const uri = pkg.open(hinted);
  const [hint] = await pkg.diagnostics(uri);
  assert.equal(hint?.severity, 3);
  assert.match(hint?.message ?? "", /nullable but .*\n.*reference an existing row/);
  const actions = (await pkg.request("textDocument/codeAction", {
    textDocument: { uri },
    range: { start: hint?.range.start, end: hint?.range.start },
    context: { diagnostics: [] },
  })) as {
    title: string;
    edit: { changes: Record<string, { range: Range; newText: string }[]> };
  }[];
  const fix = actions.find(({ title }) => /NOT NULL/.test(title))?.edit.changes[uri]?.[0];
  assert.deepEqual([fix && cut(hinted, fix.range), fix?.newText], ["", ", not null"]);

  // From a name to its definition, and back to its uses.
  const at = (line: number, character: number) => ({
    textDocument: { uri: pkg.open(TWO) },
    position: { line, character },
  });
  const defined = (await pkg.request("textDocument/definition", at(4, 30))) as { range: Range };
  assert.equal(cut(TWO, defined.range), "id int [pk]");
  const uses = (await pkg.request("textDocument/documentHighlight", at(1, 2))) as {
    range: Range;
  }[];
  assert.deepEqual(
    uses.map(({ range }) => [range.start.line, cut(TWO, range)]),
    [[4, "id"]],
  );

  // Keys and lines: of several columns, of a partial, in other schemas, from the end with the foreign key.
  const { svg, text, parts } = await produce(
    "schema",
    `TablePartial base { id int [pk] }
Table s."x & y" { ~base
  n int [not null]
  indexes { (id, n) [pk] } }
Table one { ~base }
Table many { a int [not null]
  b int [not null]
  c int [unique, not null, ref: - one.id] }
Ref: s."x & y".(id, n) <? many.(a, b)`,
  );
  assert.match(text, /^3 tables with 2 references\.\ns\.x & y\n {2}id int PK\n {2}n int PK\n/);
  assert.match(text, /\nmany\n {2}a int FK\n {2}b int FK\n {2}c int FK\n/);
  assert.match(text, /\nmany\(c\) to one\(id\): one to one/);
  assert.match(text, /\nmany\(a, b\) to s\.x & y\(id, n\): any number to one/);
  assert.equal([...svg.matchAll(/class="edge"/g)].length, 2);
  assert.doesNotMatch(svg, /"(?:black|white|lightgrey)"/);

  // A table leads to its definition and to the references that name it.
  const [b = ""] = /^Table b .*/ms.exec(TWO) ?? [];
  assert.deepEqual((await produce("schema", TWO)).parts, [
    ["a", "Table a {\n  id int [pk]\n}", "ref: ?> a.id"],
    ["b", b, "of int [not null, ref: ?> a.id]"],
  ]);
  assert.deepEqual(
    parts.map(([name, , ...references]) => [name, ...references]),
    [
      ["s.x & y", 's."x & y".(id, n)'],
      ["one", "ref: - one.id"],
      ["many", "c int [unique, not null, ref: - one.id]", "many.(a, b)"],
    ],
  );
  // The notes, which are not drawn, are in the table's label and in the words.
  const notes = await produce(
    "schema",
    "Table a [note: 'the readers'] {\n  id int [pk]\n  name text [note: '''as on\n  the card''']\n}\nTable b { id int }",
  );
  assert.deepEqual(
    notes.parts.map(([label]) => label),
    ["a: the readers; name: as on the card", "b"],
  );
  assert.match(notes.text, /\na: the readers\n {2}id int PK\n {2}name text: as on the card\nb\n/);
  assert.equal((await produce("schema", "Table a {")).status, "error");

  // Each database has a word of its own for a number that counts up.
  const counted = TWO.replace("[pk]", "[pk, increment]");
  const words = {
    postgresql: /^ {2}"id" INT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY/m,
    mysql: /^ {2}`id` int PRIMARY KEY AUTO_INCREMENT/m,
    mssql: /^ {2}\[id\] int PRIMARY KEY IDENTITY\(1, 1\)/m,
    oracle: /^ {2}"id" int GENERATED AS IDENTITY PRIMARY KEY/m,
  };
  for (const [database, word] of Object.entries(words))
    assert.match((await produce("sql", counted, { database })).text, word);
  console.log("messages, fixes, places, the drawing, its tables and the SQL hold");
} finally {
  await pkg.close();
}
