/**
 * Reads a `.smi` text: a molecule on each line, its SMILES and then its name. A line that starts with `#` is a
 * comment, as RDKit's own reader of such files has it, and three comments are read (docs/plan.md L104):
 *
 *   # find: <SMARTS> <name>    marks this group in the molecules below, up to the next such line
 *   # has: …   # lacks: …      in a page's tests: a group that each molecule has, or has not
 *   # formula: <formula> …     in a page's tests: the formula of each molecule
 *
 * RDKit does the chemistry. What is here finds the characters of each atom, which RDKit numbers in the order
 * of the text, and puts its messages in plain words.
 */
import type { Diagnostic } from "@paidia/protocol";
import type { RDKit } from "./rdkit.ts";

export interface Atom {
  /** Its characters in the SMILES. */
  start: number;
  end: number;
  symbol: string;
  hydrogens: number;
  charge: number;
  aromatic: boolean;
  /** How many atoms each ring has that it is in. */
  rings: number[];
  /** `R`, `S`, or none. */
  hand: string | undefined;
}

/** A group to look for, with the line that names it. */
export interface Pattern {
  smarts: string;
  name: string;
  line: number;
  start: number;
}

export interface Molecule {
  smiles: string;
  /** As the text calls it, or its formula. */
  name: string;
  formula: string;
  line: number;
  /** Where its SMILES starts in the line. */
  start: number;
  atoms: Atom[];
  find: Pattern | undefined;
}

export interface Fault extends Diagnostic {
  /** What to write in its place. */
  fix?: string;
}

/** A comment that says something: `# find: [OX2H] alcohol`. */
export const DIRECTIVE = /^(\s*#\s*(find|has|lacks|formula):\s*)(\S+)[ \t]*(.*?)\s*$/;
const LINE = /^(\s*)([^\s#]\S*)[ \t]*(.*?)\s*$/;
const ATOM = /\[[^\]]*\]|Br|Cl|[BCNOPSFIbcnops*]/g;
const RING = /\[[^\]]*\]|%\d\d|%\(\d+\)|\d/g;

/**
 * As many atoms may a molecule have. RDKit goes through a molecule by recursion, and its stack is small: with
 * 640 atoms in a row it cannot write the canonical SMILES, with 1,000 it cannot read them. After that it
 * fails for every other text too, so the atoms are counted before RDKit sees them.
 */
const MOST_ATOMS = 500;

const small = (n: number, digits: string) =>
  n === 1 ? "" : String(n).replace(/\d/g, (d) => digits[Number(d)] ?? d);

/** `C₂H₃O₂⁻`: carbon, hydrogen, then the others by the alphabet, as Hill has it. */
export function formulaOf(atoms: Pick<Atom, "symbol" | "hydrogens" | "charge">[]): string {
  const symbols = atoms.flatMap((a) => [a.symbol, ...Array<string>(a.hydrogens).fill("H")]);
  const rank = (s: string) => (symbols.includes("C") ? ["H", "C"].indexOf(s) : -1);
  const said = [...new Set(symbols)]
    .sort((a, b) => rank(b) - rank(a) || (a < b ? -1 : 1))
    .map((s) => s + small(symbols.filter((other) => other === s).length, "₀₁₂₃₄₅₆₇₈₉"));
  const charge = atoms.reduce((sum, a) => sum + a.charge, 0);
  const sign = charge === 0 ? "" : charge > 0 ? "⁺" : "⁻";
  return said.join("") + (sign && small(Math.abs(charge), "⁰¹²³⁴⁵⁶⁷⁸⁹") + sign);
}

/** What RDKit's JSON says of a molecule, with its defaults put in. */
function atomsOf(json: string, smiles: string, symbol: RDKit["symbol"]): Atom[] {
  const { atoms, extensions } = JSON.parse(json).molecules[0];
  const { aromaticAtoms = [], atomRings = [], cipCodes = [] } = extensions?.[0] ?? {};
  const written = [...smiles.matchAll(ATOM)];
  return atoms.map(({ z = 6, impHs = 0, chg = 0 }, n: number) => ({
    start: written[n]?.index ?? 0,
    end: (written[n]?.index ?? 0) + (written[n]?.[0].length ?? 0),
    symbol: symbol(z),
    hydrogens: impHs,
    charge: chg,
    aromatic: aromaticAtoms.includes(n),
    rings: atomRings.filter((ring: number[]) => ring.includes(n)).map((r: number[]) => r.length),
    hand: cipCodes.find(([atom]: [number, string]) => atom === n)?.[1],
  }));
}

/** What is wrong with a SMILES, in plain words, by RDKit's log. */
function wrong(rdkit: RDKit, smiles: string, log: string) {
  const atoms = [...smiles.matchAll(ATOM)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
    text: m[0],
  }));
  /** The characters that a fix replaces, if RDKit reads the text with it. */
  const fixed = (start: number, end: number, fix: string) =>
    "log" in Object(rdkit.molecule(smiles.slice(0, start) + fix + smiles.slice(end), () => ({})))
      ? {}
      : { fix };
  const atomIn = (words: RegExp) => atoms[Number(words.exec(log)?.[1] ?? -1)];
  const crowded = atomIn(/valence for atom # (\d+)/);
  if (crowded) {
    const bonds = /, (\d+), is greater/.exec(log)?.[1];
    const message = `This ${crowded.text} has ${bonds} bonds, with those to its hydrogens, and that is more than it can have.`;
    return { ...crowded, message };
  }
  const alone = atomIn(/non-ring atom (\d+) marked aromatic/);
  if (alone) {
    const fix = alone.text.toUpperCase();
    const message = `A small letter is an atom of an aromatic ring, and this ${alone.text} is in no ring: write ${fix}.`;
    return { ...alone, message, ...fixed(alone.start, alone.end, fix) };
  }
  const ring = /Unkekulized atoms: ([\d ]+)/.exec(log)?.[1]?.trim().split(" ").map(Number);
  if (ring) {
    const inRing = ring.flatMap((n) => atoms[n] ?? []);
    const message =
      "These small letters stand for an aromatic ring, but single and double bonds cannot take turns in it. A nitrogen there that has a hydrogen is written [nH].";
    for (const { start, end, text } of inRing)
      if (text === "n" && "fix" in fixed(start, end, "[nH]"))
        return { start, end, message, fix: "[nH]" };
    return { start: inRing[0]?.start ?? 0, end: inRing.at(-1)?.end ?? smiles.length, message };
  }
  if (log.includes("unclosed ring")) {
    const open = new Map<string, number>();
    for (const { 0: digit, index } of smiles.matchAll(RING))
      if (!digit.startsWith("[") && !open.delete(digit)) open.set(digit, index);
    const [digit = "", start = 0] = [...open][0] ?? [];
    const message = `Ring ${digit} begins here and does not end: write ${digit} again after the atom that closes it.`;
    return { start, end: start + digit.length, message };
  }
  const place = Number(/around position (\d+)/.exec(log)?.[1] ?? 0);
  if (place === 0) {
    const said = log.split("\n")[0]?.replace(/^\[[\d:]+\]\s*(SMILES Parse Error: )?/, "");
    return { start: 0, end: smiles.length, message: `RDKit: ${said}` };
  }
  const at = place - 1;
  return { start: at, end: at + 1, ...unread(smiles, at, log, fixed) };
}

/** What is wrong at the character where RDKit stopped reading. */
function unread(
  smiles: string,
  at: number,
  log: string,
  fixed: (start: number, end: number, fix: string) => { fix?: string },
): { start?: number; end?: number; message: string; fix?: string } {
  // Two units long for an emoji.
  const [char = ""] = smiles.slice(at);
  const bracket = smiles.lastIndexOf("[", at);
  if (bracket > smiles.lastIndexOf("]", at - 1)) {
    const end = smiles.indexOf("]", at) + 1;
    if (end === 0) return { start: bracket, message: "This [ has no ] after it." };
    const message =
      "Between brackets stand, in this order, an isotope, the symbol of an element, @ or @@, the hydrogens and the charge, as in [13CH4], [C@H] or [Na+].";
    return { start: bracket, end, message };
  }
  if (log.includes("extra open")) return { message: "This ( has no ) after it." };
  if (char === ")") return { message: "This ) has no ( before it." };
  if (char === ">")
    return { message: "This is a reaction, and a line here is one molecule, without >." };
  if (/[a-z]/i.test(char)) {
    const message =
      "Only B, C, N, O, P, S, F, Cl, Br and I stand by themselves, and b, c, n, o, p and s in an aromatic ring. Every other atom stands in brackets, as [Na+].";
    const start = /[a-z]/.test(char) && /[A-Z]/.test(smiles[at - 1] ?? "") ? at - 1 : at;
    return { start, message, ...fixed(start, at + 1, `[${smiles.slice(start, at + 1)}]`) };
  }
  if (/^[-=#$:/\\.(%]$/.test(smiles.slice(at)))
    return { message: `After ${char} something is missing.` };
  return { end: at + char.length, message: `${char} cannot stand here.` };
}

export interface Reading {
  molecules: Molecule[];
  faults: Fault[];
}

const span = (line: number, start: number, end: number) => ({
  start: { line, character: start },
  end: { line, character: end },
});

export function read(rdkit: RDKit, text: string): Reading {
  const molecules: Molecule[] = [];
  const faults: Fault[] = [];
  const patterns: Pattern[] = [];
  for (const [line, row] of text.split(/\r?\n/).entries()) {
    const [, before = "", word, smarts = "", called = ""] = DIRECTIVE.exec(row) ?? [];
    if (word === "find") {
      const start = before.length;
      const log = rdkit.refused(smarts);
      if (log === undefined) patterns.push({ smarts, name: called || smarts, line, start });
      else {
        const message =
          "RDKit cannot read this group. It is written in SMARTS, which is SMILES with choices: [OX2H] is an oxygen with two bonds, one of them to a hydrogen.";
        faults.push({ range: span(line, start, start + smarts.length), severity: 1, message });
      }
    }
    const [, blank = "", smiles, name = ""] = LINE.exec(row) ?? [];
    if (!smiles) continue;
    const start = blank.length;
    const written = smiles.match(ATOM)?.length ?? 0;
    if (written > MOST_ATOMS) {
      const message = `This molecule has ${written} atoms. No more than ${MOST_ATOMS} can be read here.`;
      faults.push({ range: span(line, start, start + smiles.length), severity: 1, message });
      continue;
    }
    const atoms = rdkit.molecule(
      smiles,
      (mol) => atomsOf(mol.get_json(), smiles, rdkit.symbol),
      true,
    );
    if ("log" in atoms) {
      const found = wrong(rdkit, smiles, atoms.log);
      faults.push({
        range: span(line, start + found.start, start + found.end),
        severity: 1,
        message: found.message,
        ...("fix" in found && found.fix ? { fix: found.fix } : {}),
      });
      continue;
    }
    const formula = formulaOf(atoms);
    const find = patterns.at(-1);
    molecules.push({ smiles, name: name || formula, formula, line, start, atoms, find });
  }
  for (const pattern of patterns) {
    const { smarts, name, line, start } = pattern;
    const below = molecules.filter((m) => m.find === pattern);
    const none = below.every(
      (m) => rdkit.molecule(m.smiles, (mol) => rdkit.places(mol, smarts).length, true) === 0,
    );
    if (none) {
      const message = `No molecule below this line has this group: ${name}.`;
      faults.push({ range: span(line, start, start + smarts.length), severity: 3, message });
    }
  }
  return { molecules, faults };
}
