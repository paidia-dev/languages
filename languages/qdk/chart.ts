/** How often each result came, as bars one below the other, and a quantum state as amplitudes and chances. */
import { type Item, STATE_KIND, type StateCell } from "@paidia/protocol";
import { stateChanges } from "@paidia/worker";
import { note } from "../show.ts";

/** Bars of one picture, and amplitudes of one state; the rest is said in words. */
const MOST = 16;
const others = (all: number) =>
  all > MOST ? [note(`These are the ${MOST} most likely of ${all}.`)] : [];
const MAX_LABEL = 26;
const ROW = 24;
/** A character of the labels, 13 px high. */
const EM = 7.9;
/** At least: a telephone's width. */
const WIDTH = 330;

/** The page's colours, and others for a page without the framework's sheet. */
const [INK, TRACK, MUTED] = [
  "var(--pg-accent, #0b6fb8)",
  "var(--pg-code-bg, #8883)",
  "var(--pg-muted, currentColor)",
];

/** A text as a part of an SVG. */
export const escaped = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
export const cut = (text: string, length: number) => {
  const signs = [...text];
  return signs.length > length ? `${signs.slice(0, length - 1).join("")}…` : text;
};
const percent = (share: number) => {
  const shown = Math.round(share * 1000) / 10;
  return `${shown === 0 && share > 0 ? "<0.1" : shown} %`;
};

/** The most frequent results, in the order of their names. */
export function bars(counts: Map<string, number>, runs: number): Item[] {
  const what = `The results of ${runs} runs`;
  const shown = [...counts]
    .sort(([, a], [, b]) => b - a)
    .slice(0, MOST)
    .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));
  const width = (texts: string[]) => Math.max(...texts.map((text) => [...text].length)) * EM;
  const labels = shown.map(([label]) => cut(label, MAX_LABEL));
  const left = width(labels) + 10;
  const right = width(shown.map(([, count]) => `${count}`));
  const bar = Math.max(60, WIDTH - left - 56 - right);
  const drawn = shown.map(([, count], i) => {
    const share = count / runs;
    const [y, end] = [(i + 1) * ROW + 6, left + bar + 50];
    const long = Math.max(share * bar, 2);
    const round = Math.min(4, long);
    return [
      `<text x='0' y='${y + 14}'>${escaped(labels[i] ?? "")}</text>`,
      `<path fill='${TRACK}' d='M${left} ${y + 3}h${bar}v12h-${bar}z'/>`,
      `<path fill='${INK}' d='M${left} ${y + 3}h${long - round}q${round} 0 ${round} ${round}v${12 - 2 * round}q0 ${round}-${round} ${round}h-${long - round}z'/>`,
      `<text x='${end}' y='${y + 14}' text-anchor='end'>${percent(share)}</text>`,
      `<text x='${end + right + 6}' y='${y + 14}' text-anchor='end' fill='${MUTED}'>${count}</text>`,
    ].join("");
  });
  const words = shown.map(([label, count]) => `${label} ${percent(count / runs)} (${count})`);
  const total = Math.ceil(left + bar + 56 + right);
  const high = (shown.length + 1) * ROW + 12;
  return [
    {
      kind: "image/svg+xml",
      data: [
        `<svg xmlns='http://www.w3.org/2000/svg' width='${total}' height='${high}' viewBox='0 0 ${total} ${high}' font-family='ui-monospace, Menlo, Consolas, monospace' font-size='13' fill='currentColor'>`,
        `<title>${escaped(cut(`${what}: ${words.join(", ")}`, 300))}</title>`,
        `<text x='0' y='18' fill='${MUTED}' font-family='sans-serif'>${what}</text>`,
        ...drawn,
        "</svg>",
      ].join(""),
      text: `${what}\n${words.join("\n")}\n`,
    },
    ...others(counts.size),
  ];
}

/** The names of the states that so many qubits have: `|00⟩`, `|01⟩`, … */
export const basis = (qubits: number): string[] =>
  Array.from({ length: 2 ** qubits }, (_, i) => `|${i.toString(2).padStart(qubits, "0")}⟩`);

/** An amplitude: `0.7071`, `-0.5i`, `0.5+0.5i`. */
export function amplitude(real: number, imaginary: number): string {
  const [a, b] = [real, imaginary].map((n) => Number(n.toFixed(4)) || 0) as [number, number];
  if (b === 0) return `${a}`;
  return `${a === 0 ? "" : a}${b > 0 && a !== 0 ? "+" : ""}${Math.abs(b) === 1 ? (b < 0 ? "-" : "") : b}i`;
}

/** The complex amplitudes of the states that are not zero, by their names: `|01⟩`. */
export type State = Map<string, [real: number, imaginary: number]>;

/** A state as a sum: `0.7071 |00⟩ + (0.5+0.5i) |11⟩`. */
export const stateText = (state: State): string =>
  [...state]
    .map(([name, [real, imaginary]]) => [amplitude(real, imaginary), name] as const)
    .map(([factor, name]) => `${/.[+-]/.test(factor) ? `(${factor})` : factor} ${name}`)
    .join(" + ");

/** The basis states to show: all of up to three qubits, else those that are not zero, the most likely. */
function namesOf(state: State): string[] {
  const qubits = (state.keys().next().value?.length ?? 2) - 2;
  if (qubits > 0 && qubits <= 3) return basis(qubits);
  return [...state]
    .map(([name, [real, imaginary]]) => [name, real ** 2 + imaginary ** 2] as const)
    .sort(([, a], [, b]) => b - a)
    .slice(0, MOST)
    .map(([name]) => name)
    .sort();
}

/** What a program has at one moment: the state, empty before the first qubit, and the names that hold no qubit. */
export interface Left {
  state: State;
  values: StateCell[];
}

/** That as an item, with what is new since `before`; as words for a page that does not know the kind. */
export function leftItems(left: Left, isKnown: boolean, before = left): Item[] {
  const groupsOf = ({ state, values }: Left, names: string[]) => {
    const cells = (of: (...number: [number, number]) => string) =>
      names.map((name): StateCell => ({ name, value: of(...(state.get(name) ?? [0, 0])) }));
    return [
      { title: "Amplitudes", cells: cells(amplitude) },
      { title: "Chances", cells: cells((a, b) => percent(a ** 2 + b ** 2)) },
      { title: "Variables", cells: values },
    ];
  };
  const names = namesOf(left.state);
  // A state of other qubits says nothing of these.
  const [old] = before.state.keys();
  const known = names.filter((name) => name.length === old?.length);
  const groups = stateChanges(groupsOf(left, names), groupsOf(before, known)).filter(
    ({ cells }) => cells.length > 0,
  );
  if (groups.length === 0) return [];
  const words = groups.flatMap(({ cells }) => cells.map(({ name, value }) => `${name} = ${value}`));
  return [
    isKnown ? { kind: STATE_KIND, data: { groups } } : note(words.join("\n")),
    ...others(left.state.size),
  ];
}
