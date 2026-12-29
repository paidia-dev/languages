/**
 * Checks of the built package that the conformance kit does not make: that the sound has the pitches, the length
 * and the places that the notes say, and a wave for each instrument, what a picture of the score holds, the files,
 * the verdicts, and that the editor and the outputs name the same mistakes. Run under Node.js, in the world the
 * sandbox frame gives a worker, by the `alphatex-behaviour` check:
 *
 *   node languages/alphatex/behaviour.check.ts <package-dir>
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { startPackage } from "@paidia/core/conformance";
import type { Diagnostic, Item, Range, SoundCue, SoundTrack } from "@paidia/protocol";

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

const FILE = "application/vnd.playground.file+json";

const example = (name: string) => readFileSync(join(dir, `examples/${name}.atex`), "utf8");
async function items(text: string, output: string, args = {}, on = pkg) {
  const uri = on.open(text);
  const params = { textDocument: { uri }, output, trigger: "run" as const, args };
  return (await on.produce(params)).items;
}
/** The text of a range, which is in one line. */
const written = (text: string, { start, end }: Range) =>
  (text.split("\n")[start.line] as string).slice(start.character, end.character);

interface Heard {
  alt: string;
  cues: SoundCue[];
  tracks?: SoundTrack[];
  samples: Float32Array;
  rate: number;
  seconds: number;
  /** The loudest sample. */
  peak: number;
}
async function listen(text: string, args = {}): Promise<Heard> {
  const all = await items(text, "sound", args);
  const sound = all.find(({ kind }) => kind === "audio/wav");
  const data = sound?.data as Pick<Heard, "alt" | "cues" | "tracks"> & { base64: string };
  const wav = Buffer.from(data.base64, "base64");
  const samples = Float32Array.from({ length: (wav.length - 44) / 2 }, (_, i) => {
    return wav.readInt16LE(44 + 2 * i) / 32_768;
  });
  const rate = wav.readUInt32LE(24);
  const peak = samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
  return { ...data, samples, rate, seconds: samples.length / rate, peak };
}

/** The pitch that is heard at a moment, as MIDI counts them: the shift at which the sound is most like itself. */
function pitchAt({ samples, rate }: Heard, ms: number): number {
  const from = Math.round((ms / 1000) * rate);
  const window = samples.subarray(from, from + 2048);
  const likeness = (lag: number) => {
    let [product, own, shifted] = [0, 0, 0];
    for (let i = 0; i + lag < window.length; i++) {
      const [a, b] = [window[i] as number, window[i + lag] as number];
      product += a * b;
      own += a * a;
      shifted += b * b;
    }
    return product / Math.sqrt(own * shifted || 1);
  };
  const lags = Array.from({ length: Math.floor(rate / 60) }, (_, lag) => likeness(lag));
  const shortest = Math.floor(rate / 1200);
  const most = Math.max(...lags.slice(shortest));
  // Twice the period is as like, so the first high peak.
  const lag = lags.findIndex(
    (like, i) =>
      i >= shortest &&
      like > 0.93 * most &&
      like >= (lags[i - 1] ?? 0) &&
      like >= (lags[i + 1] ?? 0),
  );
  return Math.round(69 + 12 * Math.log2(rate / lag / 440));
}
/** The pitches of a tune, each in the first half of its note. */
const tune = (heard: Heard) =>
  heard.cues.map(({ startMs, endMs = startMs }) =>
    pitchAt(heard, startMs + (endMs - startMs) * 0.25),
  );

/** A tune for one guitar, with words, whose pitches and lengths are known. */
const ODE = String.raw`\title "Ode to Joy"
\music "Ludwig van Beethoven"
\tempo 120
\track "Guitar"
\instrument "Acoustic Guitar Nylon"
\lyrics "Freu-de schö-ner Göt-ter-fun-ken, Toch-ter aus E-ly-si-um, wir be-tre-ten feu-er-trun-ken, Himm-li-sche, dein Hei-lig-tum!"

0.1.4 0.1.4 1.1.4 3.1.4 | 3.1.4 1.1.4 0.1.4 3.2.4 |
1.2.4 1.2.4 3.2.4 0.1.4 | 0.1.4 {d} 3.2.8 3.2.2 |
0.1.4 0.1.4 1.1.4 3.1.4 | 3.1.4 1.1.4 0.1.4 3.2.4 |
1.2.4 1.2.4 3.2.4 0.1.4 | 3.2.4 {d} 1.2.8 1.2.2
`;
const LINE = [64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64];
const TUNE = [...LINE, 64, 62, 62, ...LINE, 62, 60, 60];
{
  const ode = await listen(ODE);
  expect("a tune has the pitches of its notes", tune(ode), TUNE);
  expect("and the length of its bars", ode.seconds, 16);
  expect("loud, and nothing cut off", ode.peak > 0.85 && ode.peak < 0.95, true);
  expect("it ends in silence", Math.abs(ode.samples.at(-1) as number) < 0.02, true);
  expect(
    "a dotted note is marked while it sounds",
    [ode.cues[12]?.startMs, ode.cues[12]?.endMs],
    [6000, 6750],
  );
  const places = ode.cues.slice(0, 4).map(({ range }) => written(ODE, range as Range));
  expect("each note where it is written", places, ["0.1.4", "0.1.4", "1.1.4", "3.1.4"]);
  expect(
    "the words that are sung",
    ode.cues.map(({ text }) => text).join(""),
    /^Freude schöner Göt/,
  );
  expect("the sound in words", ode.alt, /^Ode to Joy, music by Ludwig .* tempo 120, 8 bars\.$/);

  expect("one instrument has the wave of the whole", ode.tracks, undefined);

  const slow = await listen(ODE, { tempo: 50 });
  expect("half as fast, twice as long", [slow.seconds, slow.cues[1]?.startMs], [32, 1000]);
  expect("and as high", tune(slow), TUNE);
}
{
  const rest = "\\tempo 120\nr.1 | r.1\n";
  expect("rests are silent", (await listen(rest)).peak, 0);
  expect("but for the metronome", (await listen(rest, { metronome: true })).peak > 0.5, true);
  const capo = '\\track "Guitar"\n\\staff\n\\capo 2\n0.1.2 3.1.2\n';
  expect("a capo makes it higher", tune(await listen(capo)), [66, 69]);
  const riff = await listen(example("riff"));
  expect("a repeated part is heard twice", riff.seconds, (4 * 4 * 60) / 112);
  const together = riff.cues.filter(({ startMs }) => startMs === 0);
  expect("instruments sound together", together.length, 2);
}
const track = (name: string, instrument: string, notes: string) =>
  `\\track "${name}"\n\\instrument ${instrument}\n${instrument === "percussion" ? "\\articulation defaults\n" : ""}${notes}\n`;
{
  /** Where each instrument is heard, in tenths of the piece. */
  const heardIn = ({ tracks = [] }: Heard) =>
    tracks.map(({ title, wave }) => {
      const tenths = Array.from({ length: 10 }, (_, i) =>
        Math.max(...wave.slice(100 * i, 100 * i + 100)),
      );
      return `${title} ${tenths.map((loud) => (loud > 0.1 ? "x" : "-")).join("")}`;
    });
  const band = await listen(
    track("Kit", "percussion", "KickHit.1 | r.1 | r.1 | r.1 | r.1") +
      track("Flute", "Flute", "r.1 | C5.1 | r.1 | r.1 | r.1") +
      track("Hats", "percussion", "r.1 | r.1 | r.1 | HiHatClosed.1 | r.1"),
  );
  expect("each instrument has its wave, and two tracks of drums are one", heardIn(band), [
    "Kit, Hats x-----x---",
    "Flute --xxx-----",
  ]);
  expect("the sound has the flute too", pitchAt(band, 2500), 72);
  const click = await listen(track("A", "Flute", "r.1") + track("B", "Cello", "r.1"), {
    metronome: true,
  });
  expect(
    "the metronome is heard, and is no instrument",
    [click.peak > 0.5, ...heardIn(click)],
    [true, "A ----------", "B ----------"],
  );
}
{
  const part = `${"C4.1 | ".repeat(130)}C4.1\n`;
  const all = await items(
    `\\tempo 60\n${["A", "B", "C"].map((name) => track(name, "Flute", part)).join("")}`,
    "sound",
  );
  expect("a piece that is too long ends early, and says so", all.at(-1)?.data, /seven minutes/);
  const { tracks } = (all[0] as Item).data as Heard;
  expect("and three instruments of it have one wave", tracks, undefined);
  const still = await items("\\tempo 60\nC4.4 | \\tempo -5\nC4.4\n", "sound");
  expect("and one without a tempo is not played", still[0]?.data, /tempo of 0 or less/);
}

const placed = (range: unknown) => JSON.stringify(range);
const pictures = async (text: string) =>
  (await items(text, "score")).filter(({ kind }) => kind === "image/svg+xml");
{
  const [ode, ...others] = await pictures(ODE);
  expect("a short piece is one picture", others.length, 0);
  const places = new Set(ode?.areas?.flatMap(({ ranges }) => ranges).map(placed));
  const heard = (await listen(ODE)).cues.map(({ range }) => placed(range));
  expect(
    "where each note that is heard has a place",
    heard.filter((at) => !places.has(at)),
    [],
  );
  expect("in words", ode?.text, /^Ode to Joy, music by .* 8 bars\.$/);
  expect("the words too, as its title", ode?.data, /^<svg [^>]*><title>Ode to Joy, music/);
  // The page's own colours and no font that it lacks.
  expect(
    "no black, and no letter of the music font",
    ode?.data,
    /^(?!.*(#000|class="at"|[\uE000-\uF8FF]))/s,
  );

  const long = Array.from({ length: 60 }, () => "C4.4 D4.4 E4.4 F4.4").join(" |\n");
  const pages = await pictures(long);
  expect("a long piece has pages", pages.length > 1, true);
  const lines = pages.flatMap(({ areas = [] }) => areas.map(({ ranges }) => ranges[0]?.start.line));
  const bars = Array.from({ length: 60 }, (_, bar) => Array(4).fill(bar)).flat();
  expect("each with the places of its beats", lines, bars);
  const [first] = pages[1]?.areas ?? [];
  expect("which count from its own top", first && first.box[1] < 100, true);
  expect("and are named", first?.label, /^bar \d+, beat 1$/);
  // Its outline is by far the longest path. alphaTab's authors ask that it stays visible.
  expect("alphaTab's logo is on the first page", pages[0]?.data, /<path d="[^"]{10000,}"/);
}
{
  // A page that knows no sounds.
  const old = await startPackage(dir, { variant: 0, kinds: ["text/plain", FILE] });
  const saved = [...(await items(ODE, "files")), ...(await items(ODE, "sound", {}, old))];
  await old.close();
  const starts = saved.map(({ data }) => {
    const { name, base64 } = data as { name: string; base64: string };
    return [name, atob(base64).slice(0, 4)];
  });
  expect("the files to save, and the sound as one where no page plays it", starts, [
    ["Ode-to-Joy.gp", "PK\u0003\u0004"],
    ["Ode-to-Joy.mid", "MThd"],
    ["Ode-to-Joy.wav", "RIFF"],
  ]);
}
{
  const tests = example("tests.tests");
  const verdicts = async (text: string) =>
    (await pkg.run(text, { output: "check", tests })).verdicts.map(({ message }) => message);
  expect(
    "the same tune on the strings of a guitar passes",
    await verdicts(
      '\\track "Guitar"\n1.2.4 1.2.4 3.1.4 3.1.4 | 5.1.4 5.1.4 3.1.2 |\n1.1.4 1.1.4 0.1.4 0.1.4 | 3.2.4 3.2.4 1.2.2\n',
    ),
    [undefined, undefined, undefined, undefined],
  );
  expect(
    "what is wrong, bar by bar",
    await verdicts(
      "C4.4 C4.4 A4.4 G4.4 | A4.4 A4.2 G4.4 |\nF4.4 F4.4 E4.4 | D4.4 D4.4 (C4 E4).2 | C4.1\n",
    ),
    [
      "Beat 3 is too high.",
      "Beat 2 is too long.",
      "Beat 4 is missing.",
      "Beat 3 has 2 notes and needs 1.",
      "There is one beat too many.",
    ],
  );
}
{
  const text = example("mistakes");
  const uri = pkg.open(text);
  const seen = (all: Diagnostic[]) => all.map(({ code, range }) => [code, written(text, range)]);
  const edited = seen(await pkg.diagnostics(uri));
  expect("the editor marks each mistake", edited.length, 3);
  const run = await pkg.run(text, { output: "score" });
  expect("and a run names the same ones", seen(run.diagnostics), edited);
}

await pkg.close();
if (failed) process.exitCode = 1;
