/**
 * The answers of a query as items: a table with a column for each variable and a row for each answer. In a program
 * that asks for trees, each answer stands by itself: its terms drawn, and the rest of it as a table before them.
 */
import type { Item } from "@paidia/protocol";
import { note, table } from "../show.ts";
import { type Term, tree } from "./tree.ts";

/** What runner.pl's `solve` answers. */
export interface Solved {
  status: "true" | "false" | "error" | "limit";
  vars: string[];
  rows: string[][];
  /** The values that are drawn, beside those of `rows`. */
  drawings: (Term | null)[][];
  /** What constraints leave open in each answer. */
  residuals: string[];
  more: boolean;
}

/** The answers that are drawn; the table has the others. */
const MAX_DRAWN = 20;

/** None for an answer that says only that the query is true. `most`: how many answers were asked for. */
export function answers({ vars, rows, drawings, residuals, more }: Solved, most: number): Item[] {
  // A variable the answers leave unbound has nothing to show.
  const shown = [...vars.keys()].filter((i) => rows.some((row) => row[i] !== vars[i]));
  const isDrawn = drawings.some((row) => row.some((drawing) => drawing !== null));
  const drawn = isDrawn ? rows.slice(0, MAX_DRAWN) : [];
  const tableOf = (some: string[][], from: number, columns: number[]): Item[] => {
    const left = residuals.slice(from, from + some.length);
    const isConstrained = left.some((goals) => goals !== "");
    if (some.length === 0 || (columns.length === 0 && !isConstrained)) return [];
    return [
      table(
        [...columns.map((i) => vars[i] ?? ""), ...(isConstrained ? ["constraints"] : [])],
        some.map((row, n) => [
          ...columns.map((i) => row[i] ?? ""),
          ...(isConstrained ? [left[n] ?? ""] : []),
        ]),
      ),
    ];
  };
  const pictures = drawn.flatMap((row, n) => {
    const trees = shown.flatMap((i) => {
      const term = drawings[n]?.[i];
      const name = `${vars[i]}${rows.length > 1 ? `, answer ${n + 1}` : ""}`;
      return term ? [tree(name, term, `${vars[i]} = ${row[i]}`)] : [];
    });
    const rest = shown.filter((i) => !drawings[n]?.[i]);
    return [...tableOf([row], n, rest), ...trees];
  });
  return [
    ...pictures,
    ...tableOf(rows.slice(drawn.length), drawn.length, shown),
    ...(more ? [note(`More answers exist; the first ${most} are shown.`)] : []),
  ];
}
