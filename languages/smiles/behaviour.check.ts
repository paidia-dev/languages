/**
 * Checks of the built package that the conformance kit does not make: the places of the atoms, marked groups,
 * the words of each error and the fixes, each group that completion offers, and the verdicts of a page's
 * tests. Run under Node.js, in the world the sandbox frame gives a worker, by the `smiles-behaviour` check:
 *
 *   node languages/smiles/behaviour.check.ts <package-dir>
 */
import { isDeepStrictEqual } from "node:util";
import { itemsToText, startPackage } from "@paidia/core/conformance";
import type { Diagnostic } from "@paidia/protocol";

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

/** The drawing of a text's first molecule and all that is said, by a cursor in its first line or by none. */
async function structure(text: string, character?: number) {
  const at = { line: 0, character: character ?? 0 };
  const range = character === undefined ? {} : { range: { start: at, end: at } };
  const textDocument = { uri: pkg.open(text) };
  const { items } = await pkg.produce({
    ...{ output: "structure", trigger: "run", textDocument },
    ...range,
  });
  const picture = items.find((i) => i.kind === "image/svg+xml");
  return { svg: String(picture?.data), said: itemsToText(items), areas: picture?.areas ?? [] };
}

const ACID = "CC(=O)Oc1ccccc1 Phenyl acetate\n";
const plain = await structure(ACID);
expect(
  "letters have the colour of their element",
  plain.svg,
  /class='atom-2' [^>]*fill='var\(--pg-ansi-1\)'/,
);
const { svg: sided } = await structure("F/C=C/[C@H](Cl)Br");
expect("no colour of its own, with what is noted at bonds", /#[0-9A-F]{6}/i.test(sided), false);
const [, , third] = plain.areas;
expect("each atom has a place in the drawing", plain.areas.length, 10);
expect("its name", third?.label, "atom 3: oxygen");
expect("its place in the text", third?.ranges, [
  { start: { line: 0, character: 4 }, end: { line: 0, character: 5 } },
]);
const [left = 0, top = 0, width = 0, height = 0] = third?.box ?? [];
const [, x, y] = (/class='atom-2' d='M (\S+) (\S+)/.exec(plain.svg) ?? []).map(Number);
expect("its letter is there", [x, y].map(Number.isFinite), [true, true]);
expect(
  "and in its box",
  Number(x) > left && Number(x) < left + width && Number(y) > top && Number(y) < top + height,
  true,
);
expect(
  "a bond's cursor is at the atom before it",
  (await structure(ACID, 3)).said,
  /At the cursor: a carbon atom\n/,
);
expect(
  "an aromatic atom in words",
  (await structure(ACID, 9)).said,
  /At the cursor: a carbon atom, aromatic, with 1 hydrogen, in a ring of 6\n/,
);
expect("a cursor in the name is at none", /cursor/.test((await structure(ACID, 20)).said), false);
expect("a charge", (await structure("[NH4+]", 2)).said, /with 4 hydrogens, with the charge \+1\n/);
expect(
  "a hydrogen that is written is drawn",
  (await structure("[H]O[H]")).said,
  /H₂O, with 3 atoms/,
);
const found = await structure("# find: O=C ketone\nCC(=O)C\nCCO\n");
expect("a marked group", found.svg, /<g opacity="0.35"><path class='bond-1 /);
expect("how often a group is there", found.said, /ketone: 1 place, marked\n.*ketone: none\n/s);

/** Each group that completion offers is in a molecule of its own and in no other. */
const OF: Record<string, string> = {
  alcohol: "CCO",
  aldehyde: "CC=O",
  amide: "CC(=O)N",
  amine: "CN",
  "aromatic ring": "c1ccccc1",
  "carboxylic acid": "CC(=O)O",
  "double bond": "C=C",
  ester: "CC(=O)OC",
  ether: "COC",
  halide: "CCl",
  ketone: "CC(=O)C",
  nitrile: "CC#N",
  phenol: "Oc1ccccc1",
  thiol: "CS",
};
const offered = (await pkg.request("textDocument/completion", {
  textDocument: { uri: pkg.open("# find: ") },
  position: { line: 0, character: 8 },
})) as { label: string; textEdit: { newText: string } }[];
const groups = Object.fromEntries(offered.map((i) => [i.label, i.textEdit.newText]));
expect("the groups offered", Object.keys(groups), Object.keys(OF));
for (const [name, text] of Object.entries(groups)) {
  const others = Object.entries(OF)
    .filter(([other]) => other !== name && !(name === "aromatic ring" && other === "phenol"))
    .map(([, smiles]) => smiles);
  const { said } = await structure(`# find: ${text}\n${OF[name]}\n${others.join("\n")}\n`);
  const counts = [...said.matchAll(/: (none|\d+ places?)/g)].map(([, n]) => n);
  expect(name, counts, ["1 place", ...others.map(() => "none")]);
}

/** The words of each error, where it is, and what the fix makes of the line. */
const ERRORS: [string, RegExp, string, string?][] = [
  ["CC(C)(C)(C)C", /^This C has 5 bonds/, "C"],
  ["C1CCC", /^Ring 1 begins here/, "1"],
  ["CC(C", /^This \( has no \)/, "("],
  ["CC)C", /^This \) has no \(/, ")"],
  ["CC=", /^After = something is missing/, "="],
  ["C==C", /^= cannot stand here/, "="],
  ["C!", /^! cannot stand here/, "!"],
  ["C😀C", /^😀 cannot stand here/, "😀"],
  ["cC", /is in no ring: write C/, "c", "CC"],
  ["c1cccn1", /cannot take turns/, "n", "c1ccc[nH]1"],
  ["c1cccc1", /cannot take turns/, "c1cccc"],
  ["NaCl", /stands in brackets/, "Na", "[Na]Cl"],
  ["C[Foo]C", /^Between brackets stand/, "[Foo]"],
  ["C[Na", /^This \[ has no \]/, "[Na"],
  ["CC>>C", /^This is a reaction/, ">"],
  ["C11", /^RDKit: duplicated ring closure 1/, "C11"],
  ["# find: [OX2H\nCO", /^RDKit cannot read this group/, "[OX2H"],
  ["# find: N\nCO", /^No molecule below this line has this group: N\./, "N"],
];
for (const [text, words, at, fixed] of ERRORS) {
  const uri = pkg.open(text);
  const all: Diagnostic[] = await pkg.diagnostics(uri);
  const [fault] = all;
  expect(`${JSON.stringify(text)}: one error`, all.length, 1);
  if (!fault) continue;
  const line = text.split("\n")[fault.range.start.line] ?? "";
  const { start, end } = fault.range;
  expect(fault.message, fault.message, words);
  expect("its place", line.slice(start.character, end.character), at);
  const actions = (await pkg.request("textDocument/codeAction", {
    textDocument: { uri },
    range: fault.range,
    context: { diagnostics: [] },
  })) as { edit: { changes: Record<string, { newText: string }[]> } }[];
  const fix = actions[0]?.edit.changes[uri]?.[0]?.newText;
  const after =
    fix === undefined
      ? undefined
      : line.slice(0, start.character) + fix + line.slice(end.character);
  expect("its fix", after, fixed);
}

/** The verdicts of a page's tests on a text. */
async function verdicts(text: string, tests: string) {
  const textDocument = { uri: pkg.open(text) };
  const answer = await pkg.produce({ output: "check", trigger: "run", textDocument, tests });
  return `${answer.status}\n${itemsToText(answer.items)}`;
}
expect(
  "another spelling of the right molecule",
  await verdicts("OC(=O)C", "CC(=O)[OH] Acetic acid"),
  "ok\nok Acetic acid\n",
);
expect(
  "the right formula, joined differently",
  await verdicts("COC", "CCO Ethanol"),
  /FAIL Ethanol: The formula C₂H₆O is right/,
);
expect(
  "another arrangement in space",
  await verdicts("C[C@H](N)O", "C[C@@H](N)O One of a pair"),
  /FAIL One of a pair: The right atoms are joined/,
);
expect(
  "another formula, both named",
  await verdicts("CC", "CCO Ethanol"),
  /FAIL Ethanol.*C₂H₆O.*C₂H₆/s,
);
expect(
  "a test that cannot be read",
  await verdicts("CC", "# lacks: [OX2H no alcohol\nC1CC open"),
  /FAIL no alcohol: RDKit cannot read this group: \[OX2H\nFAIL C1CC open: Ring 1 begins here/,
);
expect("no molecule", await verdicts("", "CCO"), /FAIL C₂H₆O: There is no molecule yet\./);
expect(
  "what each molecule has",
  await verdicts(
    "CCO a\nCC b",
    "# has: O oxygen\n# lacks: N nitrogen\n# formula: C2H6O the formula",
  ),
  /FAIL oxygen: b does not have it\.\nok nitrogen\nFAIL the formula/,
);
expect("a formula with a charge", await verdicts("CC(=O)[O-]", "# formula: C2H3O2-"), /^ok/);
expect(
  "a line that cannot be read",
  await verdicts("CCO\nCC(", "CCO Ethanol"),
  /^error\nok Ethanol\n2:3 error: /,
);

// The longest molecule that is read, and one atom more, which is refused before RDKit runs out of stack.
const properties = async (text: string) => {
  const textDocument = { uri: pkg.open(text) };
  return itemsToText(
    (await pkg.produce({ output: "properties", trigger: "run", textDocument })).items,
  );
};
const long = "C".repeat(500);
expect("a long molecule", (await structure(long)).said, /with 500 atoms drawn/);
expect("its properties", await properties(long), new RegExp(`Canonical SMILES\\s+${long}\\n`));
expect("one too long", await properties(`${long}C`), /^1:1 error: This molecule has 501 atoms\./);
expect(
  "one too long in a test",
  await verdicts("CCO", `${long}C`),
  /FAIL C+: This molecule has 501 atoms\./,
);
expect("the next one", await properties("CCO"), /InChIKey\s+LFQSCWFLJHTTHZ-UHFFFAOYSA-N/);

await pkg.close();
process.exit(failed === 0 ? 0 : 1);
