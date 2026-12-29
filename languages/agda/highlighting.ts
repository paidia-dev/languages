/**
 * What the editor learns from the highlighting that a load gives (`Response.highlighting`): the colours of
 * the names, where each is bound, and its other places. Agda gives it once it knows what every name of the
 * text means, also if a type is wrong after that; for a text that does not get so far there is none.
 *
 * Only the names are taken. The grammar has the colours of the rest, which needs no Agda: keywords, symbols
 * such as `→`, comments, literals, and the sorts `Set` and `Prop`.
 */
import type { Position } from "@paidia/worker";
import type { Highlight } from "./messages.ts";

type Range = { start: Position; end: Position };

/** LSP's token types, of which the page makes its themes' colours. */
export const TOKEN_TYPES = ["namespace", "type", "enumMember", "function", "parameter", "variable"];

/** The type for each of Agda's words for a name. */
const TYPE_OF: Record<string, (typeof TOKEN_TYPES)[number]> = {
  module: "namespace",
  datatype: "type",
  record: "type",
  inductiveconstructor: "enumMember",
  coinductiveconstructor: "enumMember",
  function: "function",
  // It is used as a function: `right p`.
  field: "function",
  macro: "function",
  postulate: "function",
  // Such as `_+_` of the natural numbers.
  primitive: "function",
  argument: "parameter",
  bound: "variable",
  generalizable: "variable",
};

/** A name in the document. */
export interface Name {
  range: Range;
  /** Its place in `TOKEN_TYPES`. */
  type: number;
  /** Where Agda counts it. */
  at: number;
  bound?: Highlight["bound"];
}

/** Agda's places of a text, the code points counted from 1, as LSP's. */
function places(text: string): (at: number) => Position {
  const all: Position[] = [];
  let line = 0;
  let character = 0;
  for (const point of text) {
    all.push({ line, character });
    if (point === "\n") [line, character] = [line + 1, 0];
    else character += point.length;
  }
  const end = { line, character };
  return (at) => all[at - 1] ?? end;
}

/** The names of a text, in its order. */
export function namesOf(text: string, highlighting: readonly Highlight[]): Name[] {
  const place = places(text);
  const names = new Map<number, Name>();
  for (const { from, to, atoms, bound } of highlighting) {
    const kind = atoms.find((atom) => Object.hasOwn(TYPE_OF, atom));
    if (kind === undefined) continue;
    const range = { start: place(from), end: place(to) };
    if (kind === "primitive" && /^(?:Set|Prop)/.test(wordAt(text, range.start))) continue;
    // What is said last holds: which `[]` it is follows from its type.
    const type = TOKEN_TYPES.indexOf(TYPE_OF[kind] ?? "");
    names.set(from, { range, type, at: from, ...(bound && { bound }) });
  }
  return [...names.values()].sort((a, b) => a.at - b.at);
}

/** The name at a place of the text. */
const wordAt = (text: string, { line, character }: Position): string =>
  /^[^\s(){};."@]+/.exec((text.split("\n")[line] ?? "").slice(character))?.[0] ?? "";

/** The names in LSP's encoding, where each counts from the one before it. */
export const tokens = (names: readonly Name[]): number[] =>
  names.flatMap(({ range: { start, end }, type }, i) => {
    const before = names[i - 1]?.range.start ?? { line: 0, character: 0 };
    const down = start.line - before.line;
    const right = down === 0 ? start.character - before.character : start.character;
    return [down, right, end.character - start.character, type, 0];
  });

/** The name that the cursor is in or beside. */
export const nameUnder = (names: readonly Name[], { line, character }: Position) =>
  names.find(
    ({ range: { start, end } }) =>
      start.line === line && start.character <= character && character <= end.character,
  );

/** The name that is bound at a place of a file, a module at the file's start. */
export function boundAt(text: string, at: number): Range {
  const start = places(text)(at);
  const length = at === 1 ? 0 : wordAt(text, start).length;
  return { start, end: { line: start.line, character: start.character + length } };
}

/** The names in the text (`file`, as Agda names it) that mean what this one does. */
export function sameAs(
  name: Name,
  names: readonly Name[],
  file: string,
  withDeclaration: boolean,
): Name[] {
  // Agda does not say where a name is bound that `renaming` gives: there.
  const meant = ({ bound, at }: Name) => bound ?? { file, at };
  const it = meant(name);
  return names.filter((n) => {
    const { file: other, at } = meant(n);
    const declares = other === file && at === n.at;
    return other === it.file && at === it.at && (withDeclaration || !declares);
  });
}
