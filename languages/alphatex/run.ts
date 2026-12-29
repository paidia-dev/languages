/**
 * The outputs of the package `alphatex`: the score, its sound, files for other programs, and the verdicts of an
 * exercise. alphaTab reads the text, draws it and plays it.
 */
import type { Item } from "@paidia/protocol";
import { type Diagnostic, type ProduceContext, serve, soundItem, wavFile } from "@paidia/worker";
import { exporter, type model } from "@coderline/alphatab";
import { areasOf } from "../areas.ts";
import { count, note } from "../show.ts";
import { verdicts } from "./check.ts";
import { draw } from "./draw.ts";
import { play, tuneOf } from "./play.ts";
import { type Reading, read } from "./read.ts";

declare const __VERSION__: string;

/** What a run can be told: the declaration is in modules/languages/alphatex.nix. */
interface Args {
  tempo?: number;
  metronome?: boolean;
}

/** `Ode to Joy, music by Ludwig van Beethoven. Guitar, tempo 120, 8 bars.` */
function inWords({ title, music, tracks, tempo, masterBars }: model.Score): string {
  const names = tracks.map(({ name }) => name).filter(Boolean);
  const piece = [title || "Untitled", ...(music ? [`music by ${music}`] : [])];
  const facts = [...names, `tempo ${Math.round(tempo)}`, count(masterBars.length, "bar")];
  const [first = "", ...rest] = facts.join(", ");
  return `${piece.join(", ")}. ${first.toUpperCase()}${rest.join("")}.`;
}

/** A file's name from the title. */
const nameOf = ({ title }: model.Score) =>
  title
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "score";

const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const problems = (data: Diagnostic[]): Item => ({
  kind: "application/vnd.playground.diagnostics+json",
  data,
});

/** An output of a score, or what it shows for a text that is none. */
const output =
  (
    make: (reading: Reading, context: ProduceContext) => Item[] | Promise<Item[]>,
    instead: (found: Diagnostic[]) => Item = problems,
  ) =>
  async (context: ProduceContext) => {
    const reading = read(context.document.text);
    if ("score" in reading) return { status: "ok" as const, items: await make(reading, context) };
    return { status: "error" as const, items: [instead(reading)] };
  };

/** alphaTab takes any number as a tempo. */
const stands = ({ masterBars }: model.Score) =>
  masterBars.some(({ tempoAutomations }) => tempoAutomations.some(({ value }) => value <= 0));

let instruments: Uint8Array | undefined;

serve({
  name: "alphatex",
  version: __VERSION__,
  produce: {
    score: output(({ score, placeOf }) =>
      draw(score).map(({ svg, bars, beats }, i): Item => {
        const text = i === 0 ? inWords(score) : `Bars ${bars[0] + 1} to ${bars[1] + 1}`;
        const data = svg.replace(">", `><title>${escaped(text)}</title>`);
        const areas = areasOf(
          beats.map(({ beat, ...area }) => ({ ...area, ranges: [placeOf(beat) ?? []].flat() })),
        );
        return { kind: "image/svg+xml", data, text, areas };
      }),
    ),
    sound: output(
      async (reading, { args, host, file }) => {
        if (stands(reading.score)) return [note("Nothing can be played at a tempo of 0 or less.")];
        const { tempo = 100, metronome = false } = (args ?? {}) as Args;
        // Fetched when something is played for the first time.
        instruments ??= new Uint8Array(await (await fetch("sonivox.sf3")).arrayBuffer());
        const heard = play(tuneOf(reading, tempo), instruments, metronome);
        const wav = wavFile(heard.samples, heard.rate);
        const cut = heard.cut
          ? [note("A page plays seven minutes at most, so the end is missing.")]
          : [];
        if (host.kinds.includes("audio/wav"))
          return [
            soundItem(wav, inWords(reading.score), { cues: heard.cues, tracks: heard.tracks }),
            ...cut,
          ];
        file(`${nameOf(reading.score)}.wav`, wav);
        return cut;
        // The score is shown beside it and names the mistakes.
      },
      () => note("Nothing can be played while the text has a mistake."),
    ),
    files: output((reading, { file }) => {
      const name = nameOf(reading.score);
      file(`${name}.gp`, new exporter.Gp7Exporter().export(reading.score));
      file(`${name}.mid`, tuneOf(reading).file.toBinary());
      return [];
    }),
    check: output(({ score }, { tests }) => {
      if (tests === undefined) return [];
      const asked = read(tests);
      // The page's author reads these.
      if (!("score" in asked)) throw new Error(`The tests are no score: ${asked[0]?.message}`);
      const data = verdicts(score, asked.score);
      return [{ kind: "application/vnd.playground.verdicts+json", data }];
    }),
  },
});
