/**
 * The worker of the package for molecules: the language server and the outputs, both on one RDKit. The text is
 * read once (read.ts); each molecule is drawn alone, with its line as the place it comes from.
 */
import type { Item } from "@paidia/protocol";
import { type Diagnostic, type ProduceContext, type Server, serve } from "@paidia/worker";
import { areasOf } from "../areas.ts";
import { Checks } from "../checks.ts";
import { count, note, table } from "../show.ts";
import { draw } from "./draw.ts";
import { type Atom, type Reading, read } from "./read.ts";
import { loadRDKit } from "./rdkit.ts";
import { verdicts } from "./tests.ts";

const NAMES: Record<string, string> = {
  B: "boron",
  Br: "bromine",
  C: "carbon",
  Cl: "chlorine",
  F: "fluorine",
  H: "hydrogen",
  I: "iodine",
  N: "nitrogen",
  O: "oxygen",
  P: "phosphorus",
  S: "sulfur",
};
/** What the signs between the atoms mean. */
const SIGNS: [RegExp, string][] = [
  [/[()]/, "A branch: what stands between ( and ) hangs on the atom before it."],
  [/=/, "A double bond."],
  [/#/, "A triple bond."],
  [/[/\\]/, "A bond beside a double bond: / and \\ say on which side of it an atom lies."],
  [/\./, "No bond: what follows is a part of its own, as the other ion of a salt."],
  [/[%\d]/, "A ring: the two atoms with the same number behind them are joined."],
];
/** Groups to look for, as the completion after `# find:` offers them, in SMARTS. */
const GROUPS: Record<string, string> = {
  alcohol: "[CX4][OX2H]",
  aldehyde: "[CX3H1](=O)[#6]",
  amide: "[NX3][CX3]=[OX1]",
  amine: "[NX3;+0;!$(NC=O)][#6]",
  "aromatic ring": "a1aaaaa1",
  "carboxylic acid": "[CX3](=O)[OX2H]",
  "double bond": "[CX3]=[CX3]",
  ester: "[CX3](=O)[OX2][#6]",
  ether: "[OX2]([CX4,c])[CX4,c]",
  halide: "[#6][F,Cl,Br,I]",
  ketone: "[#6][CX3](=O)[#6]",
  nitrile: "[CX2]#[NX1]",
  phenol: "c[OX2H]",
  thiol: "[#6][SX2H]",
};
/** As many molecules are drawn, and stand in the table. */
const MOST = 50;
const theRest = ({ molecules: { length } }: Reading) =>
  length > MOST ? [note(`Only the first ${MOST} of ${length} molecules are shown.`)] : [];

const diagnostics = ({ faults }: Reading): Diagnostic[] => faults.map(({ fix: _, ...d }) => d);

/** `a carbon atom, aromatic, with 1 hydrogen, in a ring of 6` */
function inWords({ symbol, hydrogens, charge, aromatic, rings, hand }: Atom): string {
  const name = NAMES[symbol] ?? symbol;
  return [
    `${/^[aio]/.test(name) ? "an" : "a"} ${name} atom`,
    aromatic && "aromatic",
    hydrogens > 0 && `with ${count(hydrogens, "hydrogen")}`,
    charge !== 0 && `with the charge ${charge > 0 ? "+" : "−"}${Math.abs(charge)}`,
    rings.length > 0 && `in ${rings.map((n) => `a ring of ${n}`).join(" and ")}`,
    hand && `${hand} in the arrangement of what it is joined to`,
  ]
    .filter(Boolean)
    .join(", ");
}

/** The molecule and the atom at a place, if a SMILES stands there: the atom before it, for a bond or a digit. */
function at({ molecules }: Reading, { line, character }: { line: number; character: number }) {
  const molecule = molecules.find(
    (m) => m.line === line && m.start <= character && character <= m.start + m.smiles.length,
  );
  const atom = molecule?.atoms.findLast((a) => molecule.start + a.start <= character);
  return molecule && atom ? { molecule, atom } : undefined;
}

async function start(): Promise<Server> {
  const rdkit = await loadRDKit();
  let newest: { text: string; reading: Reading } | undefined;
  const reading = (text: string): Reading => {
    if (newest?.text !== text) newest = { text, reading: read(rdkit, text) };
    return newest.reading;
  };
  /** An output's items, after them the faults if a line could not be read. */
  const answer = ({ document }: ProduceContext, items: Item[]) => {
    const found = reading(document.text);
    const failed = found.faults.some((f) => f.severity === 1);
    if (failed)
      items.push({
        kind: "application/vnd.playground.diagnostics+json",
        data: diagnostics(found),
      });
    else if (found.molecules.length === 0) items.push(note("There is no molecule yet."));
    return { status: failed ? ("error" as const) : ("ok" as const), items };
  };
  return {
    name: "smiles",
    version: rdkit.version,
    capabilities: { codeActionProvider: { codeActionKinds: ["quickfix"] } },
    diagnose: ({ text }) => diagnostics(reading(text)),
    hover: ({ text }, position) => {
      const found = at(reading(text), position);
      if (!found) return null;
      const { molecule, atom } = found;
      const n = position.character - molecule.start;
      if (n < atom.end) return `Atom ${molecule.atoms.indexOf(atom) + 1}: ${inWords(atom)}`;
      return SIGNS.find(([sign]) => sign.test(molecule.smiles[n] ?? ""))?.[1] ?? null;
    },
    completion: ({ text }, { line, character }) => {
      const before = text.split("\n")[line]?.slice(0, character) ?? "";
      const item = (label: string, detail: string, newText: string, from: number) => ({
        label,
        kind: 15,
        detail,
        textEdit: {
          range: { start: { line, character: from }, end: { line, character } },
          newText,
        },
      });
      const find = /^\s*#\s*find:\s*/.exec(before);
      if (find)
        return Object.entries(GROUPS).map(([name, smarts]) =>
          item(name, smarts, `${smarts} ${name}`, find[0].length),
        );
      const hash = /^\s*#\s*(?=\w*$)/.exec(before);
      return hash
        ? [item("find:", "Mark a group in the molecules below", "find: ", hash[0].length)]
        : [];
    },
    requests: {
      "textDocument/codeAction": ({ range }, _signal, document) =>
        reading(document?.text ?? "").faults.flatMap(({ fix, range: place }) =>
          fix &&
          document &&
          place.start.line >= range.start.line &&
          place.start.line <= range.end.line
            ? {
                title: `Write ${fix}`,
                kind: "quickfix",
                edit: { changes: { [document.uri]: [{ range: place, newText: fix }] } },
              }
            : [],
        ),
    },
    sideBySide: ["structure", "properties"],
    produce: {
      structure: (ctx) => {
        const found = reading(ctx.document.text);
        // An editor that nobody has touched has its cursor at the very start.
        const { line, character } = ctx.range?.start ?? { line: 0, character: 0 };
        const cursor = line + character > 0 ? at(found, { line, character }) : undefined;
        const items = found.molecules.slice(0, MOST).flatMap((molecule): Item[] => {
          const { name, formula, atoms, find } = molecule;
          const title = name === formula ? formula : `${name} (${formula})`;
          const words = `Structural formula of ${title}, with ${count(atoms.length, "atom")} drawn.`;
          const atom = cursor?.molecule === molecule ? cursor.atom : undefined;
          const { svg, boxes, places } = draw(rdkit, molecule, words);
          const said = [
            title,
            ...(find
              ? [`${find.name}: ${places === 0 ? "none" : `${count(places, "place")}, marked`}`]
              : []),
            ...(atom ? [`At the cursor: ${inWords(atom)}`] : []),
          ];
          const span = (from: number, to: number) => ({
            start: { line: molecule.line, character: molecule.start + from },
            end: { line: molecule.line, character: molecule.start + to },
          });
          const areas = areasOf(
            boxes.map(({ atom, box }) => ({
              ...{ box, ranges: [span(atom.start, atom.end)] },
              label: `atom ${atoms.indexOf(atom) + 1}: ${NAMES[atom.symbol] ?? atom.symbol}`,
            })),
          );
          const source = span(0, molecule.smiles.length);
          return [
            { kind: "image/svg+xml", data: svg, text: words, source, areas },
            note(said.join("\n")),
          ];
        });
        return answer(ctx, [...items, ...theRest(found)]);
      },
      properties: (ctx) => {
        const found = reading(ctx.document.text);
        const molecules = found.molecules.slice(0, MOST);
        const columns = molecules.map(({ smiles, formula }) => {
          const said = rdkit.molecule(smiles, (mol) => {
            const d = JSON.parse(mol.get_descriptors()) as Record<string, number>;
            // `+ 0`: no `-0.00`.
            const to = (name: string, places: number) =>
              (Number((d[name] ?? 0).toFixed(places)) + 0).toFixed(places);
            return {
              Formula: formula,
              "Molar mass (g/mol)": to("amw", 2),
              "Exact mass (Da)": to("exactmw", 4),
              Rings: d["NumRings"] ?? 0,
              "Aromatic rings": d["NumAromaticRings"] ?? 0,
              Stereocentres: d["NumAtomStereoCenters"] ?? 0,
              "Rotatable bonds": d["NumRotatableBonds"] ?? 0,
              "Hydrogen bond donors": d["NumHBD"] ?? 0,
              "Hydrogen bond acceptors": d["NumHBA"] ?? 0,
              "Polar surface area (Å²)": to("tpsa", 1),
              "logP, estimated": to("CrippenClogP", 2),
              "Canonical SMILES": mol.get_smiles(),
              InChIKey: rdkit.inchiKey(mol),
            };
          });
          return said as Record<string, string | number>;
        });
        const [first] = columns;
        if (!first) return answer(ctx, []);
        const rows = Object.keys(first).map((key) => [key, ...columns.map((c) => c[key] ?? "")]);
        const properties = table(["Property", ...molecules.map((m) => m.name)], rows);
        return answer(ctx, [properties, ...theRest(found)]);
      },
      check: (ctx) => {
        const found = reading(ctx.document.text);
        if (ctx.tests === undefined) return { status: "ok" };
        const checks = new Checks(ctx);
        for (const verdict of verdicts(rdkit, found.molecules, ctx.tests)) checks.add(verdict);
        const status = checks.close("tests.smi");
        return found.faults.some((f) => f.severity === 1) ? answer(ctx, []) : { status };
      },
    },
  };
}

serve(start());
