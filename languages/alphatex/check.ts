/**
 * An exercise: whether the reader's score sounds as the author's does, a verdict for each bar. How a note is
 * written makes no difference, as a fret or as a letter. What is wrong is told without the answer.
 */
import type { model } from "@coderline/alphatab";
import type { Verdict } from "../checks.ts";
import { count } from "../show.ts";

/** The beats of a bar that are heard, of all instruments one after the other. */
const heard = (score: model.Score, bar: number): model.Beat[] =>
  score.tracks
    .flatMap(({ staves }) => staves)
    .flatMap(({ bars }) => bars[bar]?.voices ?? [])
    .flatMap(({ beats }) => beats)
    .filter(({ isRest }) => !isRest);

const pitches = ({ notes }: model.Beat): number[] =>
  notes.map(({ realValue }) => realValue).sort((a, b) => a - b);

/** The first thing that differs in a bar, in words. */
function difference(own: model.Beat[], asked: model.Beat[]): string | undefined {
  for (const [i, want] of asked.entries()) {
    const have = own[i];
    const which = `Beat ${i + 1}`;
    if (!have) return `${which} is missing.`;
    const [a, b] = [pitches(have), pitches(want)];
    if (a.length !== b.length)
      return `${which} has ${count(a.length, "note")} and needs ${b.length}.`;
    const off = a.findIndex((pitch, n) => pitch !== b[n]);
    if (off >= 0)
      return `${which} is too ${(a[off] as number) > (b[off] as number) ? "high" : "low"}.`;
    if (have.playbackStart !== want.playbackStart)
      return `${which} comes too ${have.playbackStart > want.playbackStart ? "late" : "early"}.`;
    if (have.playbackDuration !== want.playbackDuration)
      return `${which} is too ${have.playbackDuration > want.playbackDuration ? "long" : "short"}.`;
  }
  const more = own.length - asked.length;
  if (more > 0)
    return more === 1 ? "There is one beat too many." : `There are ${more} beats too many.`;
  return undefined;
}

export function verdicts(own: model.Score, asked: model.Score): Verdict[] {
  const bars = Math.max(own.masterBars.length, asked.masterBars.length);
  return Array.from({ length: bars }, (_, bar) => {
    const message = difference(heard(own, bar), heard(asked, bar));
    return { name: `Bar ${bar + 1}`, ok: message === undefined, ...(message ? { message } : {}) };
  });
}
