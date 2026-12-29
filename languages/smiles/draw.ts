/**
 * A molecule's drawing: RDKit's SVG in the page's colours. RDKit is told to mark every atom, because its marks
 * say where the atoms are, and those that are not wanted are left out here.
 */
import type { PictureArea } from "@paidia/protocol";
import type { Atom, Molecule } from "./read.ts";
import type { RDKit } from "./rdkit.ts";

/** What RDKit draws a mark in, for this file to find: no colour of an atom. */
const MARK = "#FF00FF";
const ELLIPSE = /^<ellipse cx='(.*?)' cy='(.*?)' rx='(.*?)' ry='(.*?)'/;
/** The letters of an atom, about as chemists colour them; the letter itself says which it is. */
const COLORS: Record<string, string> = {
  O: "ansi-1",
  F: "ansi-2",
  Cl: "ansi-2",
  S: "ansi-3",
  N: "ansi-4",
  Br: "ansi-5",
  I: "ansi-5",
  P: "ansi-6",
};
const escaped = (text: string) =>
  text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c] ?? c);

export interface Drawing {
  svg: string;
  /** Where the atoms are in it. */
  boxes: { atom: Atom; box: PictureArea["box"] }[];
  /** How often the group stands in the molecule. */
  places: number;
}

export function draw(rdkit: RDKit, { smiles, atoms, find }: Molecule, title: string): Drawing {
  const drawn = rdkit.molecule(
    smiles,
    (mol) => {
      const places = find ? rdkit.places(mol, find.smarts) : [];
      const svg = mol.get_svg_with_highlights(
        JSON.stringify({
          width: -1,
          height: -1,
          scalingFactor: 28,
          clearBackground: false,
          addStereoAnnotation: true,
          annotationFontScale: 0.65,
          bondNoteColour: [0, 0, 0],
          highlightColour: [1, 0, 1],
          atoms: atoms.map((_, n) => n),
          bonds: [...new Set(places.flatMap((place) => place.bonds))],
        }),
      );
      return { svg, marked: new Set(places.flatMap((p) => p.atoms)), places: places.length };
    },
    true,
  );
  if ("log" in drawn) throw new Error(drawn.log);
  const [head = "", body = ""] = drawn.svg.split("<!-- END OF HEADER -->");
  const [, width, height] = /width='(\d+)px' height='(\d+)px'/.exec(head) ?? [];
  // A letter's outline goes over several lines.
  const lines = body
    .replace("</svg>", "")
    .trim()
    .split(/\n(?=<)/);
  const atomOf = (line: string) => Number(/class='atom-(\d+)'/.exec(line)?.[1] ?? -1);
  const isMark = (line: string) => line.includes(MARK);
  const group = lines.filter(
    (line) => isMark(line) && (!line.startsWith("<ellipse") || drawn.marked.has(atomOf(line))),
  );
  const boxes = lines.flatMap((line) => {
    const [, x, y, rx, ry] = ELLIPSE.exec(line)?.map(Number) ?? [];
    const atom = atoms[atomOf(line)];
    if (!atom || !x || !y || !rx || !ry) return [];
    return [{ atom, box: [x - rx, y - ry, 2 * rx, 2 * ry] as const }];
  });
  const ink = lines
    .filter((line) => !isMark(line))
    .map((line) => {
      const color = COLORS[atoms[atomOf(line)]?.symbol ?? ""];
      return line.replaceAll("#000000", color ? `var(--pg-${color})` : "currentColor");
    });
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<title>${escaped(title)}</title>`,
    `<g opacity="0.35">${group.join("\n").replaceAll(MARK, "var(--pg-accent)")}</g>`,
    ...ink,
    "</svg>",
  ];
  return { svg: svg.join("\n"), boxes, places: drawn.places };
}
