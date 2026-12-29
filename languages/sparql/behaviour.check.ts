/**
 * Checks of the built package that the conformance kit does not make: the names of the data in the editor,
 * what each kind of query and an update show, the words and places of errors, and tests that fail. Run under
 * Node.js, in the world the sandbox frame gives a worker, by the `sparql-behaviour` check:
 *
 *   node languages/sparql/behaviour.check.ts <package-dir>
 */
import { isDeepStrictEqual } from "node:util";
import { itemsToText, startPackage } from "@paidia/core/conformance";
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

type Files = Record<string, string>;
let documents = 0;
function open(text: string, files: Files = {}): string {
  const beside = Object.entries(files).map(([name, text]) => ({ name, text }));
  const context = { firstLine: 0, codeStart: 0, afterLength: 0, files: beside };
  return pkg.open(text, { uri: `playground:///check/${++documents}.rq`, context });
}
/** What an output shows, as text. */
async function shown(text: string, files: Files = {}, output = "run", tests?: string) {
  const sent: Item[] = [];
  const given = { textDocument: { uri: open(text, files) }, output, trigger: "run" as const };
  const { items } = await pkg.produce(
    { ...given, ...(tests === undefined ? {} : { tests }) },
    { onItems: (items) => sent.push(...items) },
  );
  return itemsToText(items.length > 0 ? items : sent).trimEnd();
}
/** The labels that completion offers at the `|` of a query, or what hover says there. */
async function at(marked: string, method: "completion" | "hover", files?: Files): Promise<string> {
  const before = marked.slice(0, marked.indexOf("|")).split("\n");
  const position = { line: before.length - 1, character: before.at(-1)?.length ?? 0 };
  const uri = open(marked.replace("|", ""), files);
  const found = await pkg.request(`textDocument/${method}`, { textDocument: { uri }, position });
  if (method === "hover") return (found as { contents: { value: string } }).contents.value;
  const items = (found as { items?: { label: string }[] }).items ?? (found as { label: string }[]);
  return items.map(({ label }) => label).join(" ");
}

const EX = "PREFIX ex: <http://example.org/>\n";
const OWN = { "own.ttl": "@prefix my: <http://my.org/> .\nmy:a my:near my:b ; my:size 2.5, 3 .\n" };
expect(
  "the predicates that go with the pattern so far",
  await at(`${EX}SELECT * { ?s a ex:University ; | }`, "completion"),
  /^(?!.*ex:advisor).*foaf:name/,
);
expect(
  "the names of the page's own data, by a part, with no prefix declared",
  await at("SELECT * { ?s nea| }", "completion", OWN),
  /^my:near\b(?!.*ex:)/,
);
expect(
  "a name's triples",
  await at(`${EX}SELECT * { ex:sc|ott ?p ?o }`, "hover"),
  /^```sparql\nex:scott a foaf:Person ;\n(.*\n)*? {2}foaf:name "Dana Scott" /,
);
const uri = open("SELECT * { ?s my:near ?o }", OWN);
const diagnostics = await pkg.diagnostics(uri);
const fixes = (await pkg.request("textDocument/codeAction", {
  textDocument: { uri },
  range: diagnostics[0]?.range,
  context: { diagnostics },
})) as { title: string; edit: { changes: Record<string, { newText: string }[]> } }[];
expect(
  "a missing prefix is declared as the data have it",
  fixes.map(({ edit }) => edit.changes[uri]?.[0]?.newText),
  ["PREFIX my: <http://my.org/>\n"],
);

expect(
  "kinds of values, each once more as a query writes it",
  await shown(
    `SELECT * { VALUES (?t ?l ?n ?b ?d ?i ?u) { ("a\\"b" "chat"@fr 2.50 true "2026-01-02"^^<http://www.w3.org/2001/XMLSchema#date> <http://my.org/x> UNDEF) } }`,
    OWN,
  ),
  't\tl\tn\tb\td\ti\tu\na"b\t"chat"@fr\t2.5\ttrue\t2026-01-02\tmy:x',
);
expect(
  "blank nodes are counted as they appear",
  await shown("SELECT ?x ?y { ?x ?p ?y } ORDER BY ?p", {
    "a.nt": "_:u <x:p> _:v .\n_:v <x:q> _:u .\n",
  }),
  "x\ty\n_:b1\t_:b2\n_:b2\t_:b1",
);
expect(
  "ASK, after a comment with the name of an update",
  await shown(`# with\n${EX}ASK { ex:turing ex:advisor ex:church }`),
  "Yes.",
);
expect("no answer", await shown(`${EX}SELECT * { ?s ex:nothing ?o }`), /^There is no answer/);
expect(
  "an update shows what it changes",
  await shown("DELETE WHERE { ?s <http://my.org/size> 3 }", OWN),
  "Change\tSubject\tPredicate\tObject\nremoved\tmy:a\tmy:size\t3\nThe graph has 2 triples now.",
);
expect(
  "and is gone at the next run",
  await shown("SELECT (COUNT(*) AS ?n) { ?s ?p ?o }", OWN),
  "n\n3",
);
expect(
  "an update of a graph with a name, after a version",
  await shown('VERSION "1.2"\nINSERT DATA { GRAPH <x:g> { <x:a> <x:b> 1 } }', OWN),
  "Change\tSubject\tPredicate\tObject\tGraph\nadded\t<x:a>\t<x:b>\t1\t<x:g>\nThe graph has 4 triples now.",
);
expect(
  "a prefix with a dot, after a version",
  await shown('VERSION "1.2"\nPREFIX a.b: <x:>\nCONSTRUCT { a.b:c a.b:d "axb:" } {}', OWN),
  /\n@prefix a\.b: <x:> \.\n\na\.b:c a\.b:d "axb:" \.$/,
);
for (const [query, want] of [
  ["SELECT ?s { ?s foaf:name ?n }", "1:16 error: The prefix foaf: is not declared."],
  ["SELECT ?s { ?s ?p ?o", "1:19 error: The query cannot be read past this place."],
  ["SELECT ?s {\n  ?s ?p '😀' )\n}\n", "2:14 error: The query cannot be read past this place."],
  ["SELECT ?s { ?s ?p ?o FILTER(?o >) }", "1:33 error: The query cannot be read past this place."],
  ["", "1:1 error: The query cannot be read past this place."],
  [
    "SELECT * { SERVICE <http://a.b/> { ?s ?p ?o } }",
    /The service <http:\/\/a\.b\/> is not supported/,
  ],
  ["LOAD <http://a.b/>", "1:1 error: LOAD needs a network, and here is none."],
] as const)
  expect(query, await shown(query), want);
expect(
  "a file with a mistake, at its line",
  await shown("ASK { ?s ?p ?o }", { "own.ttl": "@prefix a: <x:> .\n\na:b c:d a:e .\n" }),
  /^1:1 error: own\.ttl:3: .*prefix c: has not been declared/,
);

const SOLUTION = `## Born after 1900\n${EX}SELECT ?p { ?p ex:born ?y FILTER(?y > 1900) } ORDER BY ?y\n`;
const MORE = `## With one more\n${EX}INSERT DATA { ex:godel ex:born 1906 }\n`;
const born = (rest: string) =>
  `${EX}SELECT ?who { ?who ex:born ?year FILTER(?year > 1900) }${rest}`;
expect(
  "another query with the same answers",
  await shown(born(" ORDER BY ?year"), {}, "check", SOLUTION + MORE),
  "ok Born after 1900\nok With one more",
);
expect(
  "the order counts where the solution has one",
  await shown(born(" ORDER BY DESC(?year)"), {}, "check", SOLUTION),
  "FAIL Born after 1900: the answers are right, but in another order",
);
expect(
  "answers written down are found out",
  await shown(
    `${EX}SELECT * { VALUES ?p { ex:church ex:kleene ex:turing ex:scott } }`,
    {},
    "check",
    SOLUTION + MORE,
  ),
  "ok Born after 1900\nFAIL With one more: missing: ex:godel: expected 5 answers, got 4 answers",
);
expect(
  "an update is compared by the graph it leaves",
  await shown(
    `${EX}DELETE WHERE { ?p ex:born ?y }`,
    {},
    "check",
    `${EX}DELETE { ?p ?b ?y } WHERE { ?p ?b ?y FILTER(?b = ex:born) }`,
  ),
  "ok The answers",
);
expect(
  "and by the names of its graphs",
  await shown(
    "INSERT DATA { GRAPH <x:h> { <x:a> <x:b> 1 } }",
    {},
    "check",
    "INSERT DATA { GRAPH <x:g> { <x:a> <x:b> 1 } }",
  ),
  /^FAIL The answers: missing: <x:a> <x:b> 1 <x:g>/,
);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
process.exit(0);
