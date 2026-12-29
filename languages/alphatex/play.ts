/** The score as sound: alphaTab makes MIDI of it, and its synthesizer plays that faster than it is heard. */
import { MAX_SOUND_CUES, type SoundCue } from "@paidia/protocol";
import { midi, type model, Settings, synth } from "@coderline/alphatab";
import type { Reading } from "./read.ts";

/** Samples a second. The lower rate is for a piece that is too long for the higher one. */
const RATES = [22_050, 11_025];
/** As many samples of 16 bits as a page takes in one sound (9 MiB). */
const MOST_SAMPLES = 4_700_000;
/** As many instruments as a page draws a wave for. */
const MOST_INSTRUMENTS = 16;
/**
 * The length of a piece times its instruments, up to which each is played by itself. The synthesizer then makes its echo for
 * each, which takes some 3 ms on a fast computer for a second of the piece.
 */
const MOST_APART_MS = 10 * 60_000;

/** The tracks on one channel of MIDI. */
interface Instrument {
  title: string;
  /** Their numbers in the file. */
  tracks: number[];
}

export interface Tune {
  file: midi.MidiFile;
  instruments: Instrument[];
  lengthMs: number;
  /** When each beat is heard, where it is written and what is sung to it. */
  cues: SoundCue[];
}

/**
 * The instruments of a score. Several tracks for the drums are one kit: they share a channel, and there a note may end that of
 * another track, as a closed hi-hat ends an open one.
 */
function instrumentsOf({ tracks }: model.Score): Instrument[] {
  const channels = new Map<number, model.Score["tracks"]>();
  for (const track of tracks) {
    const channel = track.playbackInfo.primaryChannel;
    channels.set(channel, [...(channels.get(channel) ?? []), track]);
  }
  return Array.from(channels.values(), (some) => ({
    title: some.flatMap(({ name }) => name || []).join(", "),
    tracks: some.map(({ index }) => index),
  }));
}

/** The tune of a score at `speed` percent of its tempo. */
export function tuneOf({ score, placeOf }: Reading, speed = 100): Tune {
  for (const bar of score.masterBars)
    for (const change of bar.tempoAutomations) change.value *= speed / 100;
  const file = new midi.MidiFile();
  // One track for each instrument, for the programs that open the file.
  file.format = midi.MidiFileFormat.MultiTrack;
  const handler = new midi.AlphaSynthMidiFileHandler(file);
  const maker = new midi.MidiFileGenerator(score, new Settings(), handler);
  maker.generate();
  const times = maker.tickLookup;
  const cues: SoundCue[] = [];
  for (const bar of times.masterBars) {
    for (let slice = bar.firstBeat; slice; slice = slice.nextBeat) {
      for (const { beat, playbackStart } of slice.highlightedBeats) {
        const range = placeOf(beat);
        // A long beat is in the slices of the shorter ones beside it too.
        if (!range || playbackStart !== slice.start) continue;
        const start = bar.start + playbackStart;
        const sung = beat.lyrics?.find(Boolean);
        cues.push({
          startMs: Math.max(0, times.tickToTime(start)),
          endMs: times.tickToTime(start + beat.playbackDuration),
          range,
          // `Freu-` and `de` are one word.
          ...(sung ? { text: sung.endsWith("-") ? sung.slice(0, -1) : `${sung} ` } : {}),
        });
      }
    }
  }
  const lengthMs = times.masterBars.at(-1)?.endTime ?? 0;
  return { file, instruments: instrumentsOf(score), lengthMs, cues };
}

/** A file with the notes of these tracks alone, and with all else, such as the tempo and the clicks of the metronome. */
function only(tracks: number[], file: midi.MidiFile): midi.MidiFile {
  const part = new midi.MidiFile();
  part.format = file.format;
  for (const event of file.events)
    if (!(event instanceof midi.NoteEvent) || tracks.includes(event.track)) part.addEvent(event);
  return part;
}

export interface Sound {
  samples: Float32Array;
  rate: number;
  cues: SoundCue[];
  /** What each instrument plays of it. A piece for one has none, nor has one that is long for so many. */
  tracks?: { title: string; samples: Float32Array }[];
  /** It ends before the piece does. */
  cut: boolean;
}

/** Plays a tune with the instruments of `soundFont`, in one channel and as loud as can be. */
export function play(
  { file, instruments, lengthMs, cues }: Tune,
  soundFont: Uint8Array,
  metronome: boolean,
): Sound {
  const fits = (rate: number) => (lengthMs / 1000) * rate <= MOST_SAMPLES;
  const rate = RATES.find(fits) ?? (RATES.at(-1) as number);
  const length = Math.min(MOST_SAMPLES, Math.ceil((lengthMs / 1000) * rate));
  const samples = new Float32Array(length);
  /** Plays a file into `samples`, and gives what it alone sounds like. */
  const add = (part: midi.MidiFile, clicks: boolean) => {
    const options = new synth.AudioExportOptions();
    options.sampleRate = rate;
    options.metronomeVolume = clicks ? 1 : 0;
    const player = new synth.AlphaSynthAudioExporter(options);
    player.loadSoundFont(soundFont);
    player.loadMidiFile(part);
    player.setup();
    const own = new Float32Array(length);
    for (let at = 0; at < length; ) {
      const both = player.render(1000)?.samples;
      if (!both) break;
      for (let i = 0; i + 1 < both.length && at < length; i += 2, at++) {
        own[at] = ((both[i] as number) + (both[i + 1] as number)) / 2;
        (samples[at] as number) += own[at] as number;
      }
    }
    return own;
  };
  // The sum of what each instrument plays is what alphaTab makes of all together, so nothing is played twice.
  const isApart =
    instruments.length > 1 &&
    instruments.length <= MOST_INSTRUMENTS &&
    instruments.length * lengthMs <= MOST_APART_MS;
  const tracks = isApart
    ? instruments.map((one) => ({ title: one.title, samples: add(only(one.tracks, file), false) }))
    : [];
  if (!isApart) add(file, metronome);
  else if (metronome) add(only([], file), true);

  // alphaTab plays softly, so that many instruments have room. The end fades out, or it would click.
  const loudest = samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
  const fade = rate / 50;
  if (loudest > 0)
    for (const some of [samples, ...tracks.map((track) => track.samples)])
      for (let i = 0; i < length; i++)
        (some[i] as number) *= (0.9 / loudest) * Math.min(1, (length - i) / fade);
  const heardMs = (length / rate) * 1000;
  return {
    samples,
    rate,
    cues: cues.filter(({ startMs }) => startMs < heardMs).slice(0, MAX_SOUND_CUES),
    ...(isApart && { tracks }),
    cut: !fits(rate),
  };
}
