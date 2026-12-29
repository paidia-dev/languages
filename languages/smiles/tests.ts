/**
 * A page's tests on the reader's molecules (docs/plan.md L67, L104). A test is a line of the same kind as the
 * reader's:
 *
 *   CC(=O)O Acetic acid              the reader's text has this molecule, however either writes it
 *   # has: [CX4][OX2H] an alcohol    each molecule has this group
 *   # lacks: [R] no ring             no molecule has it
 *   # formula: C2H6O the formula     each molecule has this formula
 */
import type { Verdict, Why } from "../checks.ts";
import type { RDKit } from "./rdkit.ts";
import { DIRECTIVE, type Molecule, read } from "./read.ts";

/** A SMILES as RDKit writes it, the same for every way to write a molecule; `flat`: without its arrangement. */
function canonical(rdkit: RDKit, { smiles }: Molecule, flat = false): string {
  const options = JSON.stringify({ doIsomericSmiles: !flat });
  const said = rdkit.molecule(smiles, (mol) => mol.get_smiles(options));
  return typeof said === "string" ? said : "";
}

/** Why none of the molecules is the wanted one: what the nearest has in common with it. */
function unlike(rdkit: RDKit, molecules: Molecule[], wanted: Molecule): Why {
  const same = molecules.filter((m) => m.formula === wanted.formula);
  const flat = canonical(rdkit, wanted, true);
  if (same.some((m) => canonical(rdkit, m, true) === flat))
    return {
      message:
        "The right atoms are joined. Their arrangement in space, by @, / and \\, is not the one asked for.",
    };
  if (same.length > 0)
    return {
      message: `The formula ${wanted.formula} is right, and the atoms are to be joined in another way.`,
    };
  return { expected: wanted.formula, got: molecules.map((m) => m.formula).join(", ") };
}

/** What a line of the tests is called, and why the molecules fail it, if they do. */
function judge(
  rdkit: RDKit,
  molecules: Molecule[],
  line: string,
): [string, Why | undefined] | undefined {
  const [, , word, what = "", called] = DIRECTIVE.exec(line) ?? [];
  if (word === "find") return undefined;
  if (word === "formula") {
    // The small signs become plain ones, but the raised minus a mathematical one.
    const plain = (formula: string) => formula.normalize("NFKC").replace("\u2212", "-");
    const got = molecules.find((m) => plain(m.formula) !== plain(what))?.formula;
    return [called || `The formula is ${what}`, got ? { expected: what, got } : undefined];
  }
  if (word) {
    const name = called || `${word === "has" ? "It has" : "It does not have"} ${what}`;
    if (rdkit.refused(what) !== undefined)
      return [name, { message: `RDKit cannot read this group: ${what}` }];
    const has = ({ smiles }: Molecule) =>
      rdkit.molecule(smiles, (mol) => rdkit.places(mol, what).length, true) !== 0;
    const not = molecules.find((m) => has(m) !== (word === "has"));
    const message = `${not?.name} ${word === "has" ? "does not have it" : "has it"}.`;
    return [name, not ? { message } : undefined];
  }
  const {
    molecules: [wanted],
    faults: [fault],
  } = read(rdkit, line);
  if (fault) return [line.trim(), { message: fault.message }];
  if (!wanted) return undefined;
  const right = canonical(rdkit, wanted);
  const found = molecules.some((m) => canonical(rdkit, m) === right);
  return [wanted.name, found ? undefined : unlike(rdkit, molecules, wanted)];
}

/** The verdict of each test. */
export function* verdicts(rdkit: RDKit, molecules: Molecule[], tests: string): Iterable<Verdict> {
  for (const line of tests.split("\n")) {
    const judged = judge(rdkit, molecules, line);
    if (!judged) continue;
    const [name, why] =
      molecules.length > 0 ? judged : [judged[0], { message: "There is no molecule yet." }];
    yield { name, ok: !why, ...why };
  }
}
