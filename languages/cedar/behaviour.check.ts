/**
 * Checks of the built package that the conformance kit does not make: the words and places of mistakes,
 * the files beside the policies, the links to the policy that decided, the fixes, the formatter, and tests
 * that fail. Run under Node.js, in the world the sandbox frame gives a worker, by the `cedar-behaviour` check:
 *
 *   node languages/cedar/behaviour.check.ts <package-dir>
 */
import { isDeepStrictEqual } from "node:util";
import { itemsToText, startPackage } from "@paidia/core/conformance";
import type { Item, Position } from "@paidia/protocol";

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
  return pkg.open(text, { uri: `playground:///check/${++documents}.cedar`, context });
}
async function run(output: string, text: string, files: Files = {}, tests?: string) {
  const shown: Item[] = [];
  const given = { textDocument: { uri: open(text, files) }, output, trigger: "run" as const };
  const { status, items } = await pkg.produce(
    { ...given, ...(tests === undefined ? {} : { tests }) },
    { onItems: (items) => shown.push(...items) },
  );
  return { status, items: items.length > 0 ? items : shown };
}
/** What the editor says, each as `<the text at its place>: <message>`. */
async function told(text: string, files?: Files): Promise<string[]> {
  const at = ({ line, character }: Position) =>
    text.split("\n").slice(0, line).join("\n").length + (line > 0 ? 1 : 0) + character;
  const found = await pkg.diagnostics(open(text, files));
  return found.map(
    ({ range, message }) => `${text.slice(at(range.start), at(range.end))}: ${message}`,
  );
}

const ALL = "permit (principal, action, resource);\n";
expect(
  "a mistake after characters of two and four bytes",
  await told(`// é😀\n${ALL}permit 5;\n`),
  ["5: unexpected token `5`: expected `(`"],
);
expect("a semicolon is missing", await told(ALL.replace(";", "")), [
  ": unexpected end of input: expected `;` or identifier",
]);
const TYPO = 'permit (principal, action == Action::"😀", resource);\n';
expect(
  "an action that is not in the schema",
  await told(TYPO),
  /^Action::"😀": unrecognized action/,
);
expect(
  "a schema with a mistake: its line, and the policies are not blamed",
  await told(ALL, { "schema.cedarschema": "entity A;\nentity B {\n" }),
  /^permit \(principal, action, resource\);: schema\.cedarschema:\d: .*unexpected end of input[^\n]*$/,
);
expect(
  "a request that names no entity",
  await told(ALL, { "requests.json": '[{ "principal": "alice" }]' }),
  /requests\.json: alice is no entity: write it as User::"alice"$/,
);

/** The decisions, each with the line of the policy that its row is linked to. */
async function decided(text: string, files?: Files) {
  const { items } = await run("decisions", text, files);
  const [table] = items as { data: { rows: string[][]; ranges: ({ start: Position } | null)[] } }[];
  const { rows = [], ranges = [] } = table?.data ?? {};
  return rows.map((row, at) => `${row[0]} ${ranges[at]?.start.line}: ${row.at(-1)}`);
}
const ASKED = {
  "requests.json":
    '{ "principal": "User::\\"alice\\"", "action": "Action::\\"view\\"", "resource": "Photo::\\"beach.jpg\\"" }',
};
expect("one request, on the site for photos", await decided(`// ${ALL}${ALL}`, ASKED), [
  "allow 1: the policy on line 2",
]);
expect(
  "a request that the schema does not know",
  await decided(ALL, { "requests.json": ASKED["requests.json"].replace("view", "look") }),
  ['invalid undefined: action `Action::"look"` is not defined in the supplied schema'],
);
expect(
  "without a schema a policy that fails does not count",
  await decided(`${ALL}forbid (principal, action, resource) when { resource.secret };\n`, {
    ...ASKED,
    "entities.json":
      '[{ "uid": { "type": "Photo", "id": "beach.jpg" }, "attrs": {}, "parents": [] }]',
  }),
  [
    'allow 0: the policy on line 1; the policy on line 2 does not count: `Photo::"beach.jpg"` does not have the attribute `secret`',
  ],
);

for (const depth of [20_000, 200_000]) {
  const deep = `permit (principal, action, resource) when { ${"(".repeat(depth)}true${")".repeat(depth)} };\n`;
  expect(`${depth} parentheses`, (await told(deep)).join(), /nested too deeply/);
}
expect("and Cedar goes on", await told(ALL), []);

const { items: drawn } = await run("entities", ALL, {
  "entities.json": `[{ "uid": { "__entity": { "type": "Host", "id": "a" } }, "parents": [{ "type": "Net", "id": "n" }],
    "attrs": { "at": { "__extn": { "fn": "ip", "arg": "10.0.0.1" } } } },
    { "uid": { "type": "Net", "id": "n" }, "attrs": {}, "parents": [] }]`,
});
expect(
  "entities in the longer form of their names",
  itemsToText(drawn),
  'Host::"a" -> Net::"n" in\nHost::"a"\nat: ip("10.0.0.1")\n',
);

const uri = open(TYPO);
const [fix] = (await pkg.request("textDocument/codeAction", {
  textDocument: { uri },
  range: { start: { line: 0, character: 30 }, end: { line: 0, character: 30 } },
  context: { diagnostics: [] },
})) as { edit: { changes: Record<string, { range: unknown; newText: string }[]> } }[];
expect(
  "the fix takes the whole action, a character of two units in it",
  fix?.edit.changes[uri]?.map(({ range }) => range),
  [{ start: { line: 0, character: 29 }, end: { line: 0, character: 41 } }],
);
expect(
  "the formatter",
  await pkg.request("textDocument/formatting", {
    textDocument: { uri: open("permit(principal,action,resource)when{true};") },
    options: { tabSize: 2, insertSpaces: true },
  }),
  [
    {
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 44 } },
      newText: "permit (principal, action, resource)\nwhen { true };\n",
    },
  ],
);

const request = JSON.parse(ASKED["requests.json"]) as object;
const tests = JSON.stringify([
  { name: "open", request, decision: "allow" },
  { name: "closed", request, decision: "deny" },
  { name: "by name", request, decision: "allow", reason: ["all", "policy1"] },
]);
const { status, items } = await run("check", `@id("all")\n${ALL}`, {}, tests);
expect(
  "tests that fail say why",
  [status, itemsToText(items)].join("\n"),
  [
    "ok",
    "ok open",
    "FAIL closed: decided by “all”: expected deny, got allow",
    "FAIL by name: policy1 did not decide: decided by “all”",
    "",
  ].join("\n"),
);
expect(
  "tests that are no JSON",
  itemsToText((await run("check", ALL, {}, "[")).items),
  /^FAIL tests: .*JSON/,
);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
process.exit(0);
