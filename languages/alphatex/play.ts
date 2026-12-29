/** The score as sound: alphaTab makes MIDI of it, and its synthesizer plays that faster than it is heard. */
import { MAX_SOUND_CUES, type SoundCue } from "@paidia/protocol";
import { midi, Settings, synth } from "@coderline/alphatab";
import type { Reading } from "./read.ts";

/** Samples a second. The lower rate is for a piece that is too long for the higher one. */
const RATES = [22_050, 11_025];
/** As many samples of 16 bits as a page takes in one sound (9 MiB). */
const MOST_SAMPLES = 4_700_000;

export interface Tune {
  file: midi.MidiFile;
  lengthMs: number;
  /** When each beat is heard, where it is written and what is sung to it. */
  cues: SoundCue[];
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
  return { file, lengthMs: times.masterBars.at(-1)?.endTime ?? 0, cues };
}

export interface Sound {
  samples: Float32Array;
  rate: number;
  cues: SoundCue[];
  /** It ends before the piece does. */
  cut: boolean;
}

/** Plays a tune with the instruments of `soundFont`, in one channel and as loud as can be. */
export function play(
  { file, lengthMs, cues }: Tune,
  soundFont: Uint8Array,
  metronome: boolean,
): Sound {
  const fits = (rate: number) => (lengthMs / 1000) * rate <= MOST_SAMPLES;
  const rate = RATES.find(fits) ?? (RATES.at(-1) as number);
  const options = new synth.AudioExportOptions();
  options.sampleRate = rate;
  options.metronomeVolume = metronome ? 1 : 0;
  const player = new synth.AlphaSynthAudioExporter(options);
  player.loadSoundFont(soundFont);
  player.loadMidiFile(file);
  player.setup();
  const samples = new Float32Array(Math.min(MOST_SAMPLES, Math.ceil((lengthMs / 1000) * rate)));
  let at = 0;
  let loudest = 0;
  while (at < samples.length) {
    const both = player.render(1000)?.samples;
    if (!both) break;
    for (let i = 0; i + 1 < both.length && at < samples.length; i += 2) {
      const sample = ((both[i] as number) + (both[i + 1] as number)) / 2;
      loudest = Math.max(loudest, Math.abs(sample));
      samples[at++] = sample;
    }
  }
  // alphaTab plays softly, so that many instruments have room. The end fades out, or it would click.
  const fade = rate / 50;
  if (loudest > 0)
    for (let i = 0; i < at; i++)
      (samples[i] as number) *= (0.9 / loudest) * Math.min(1, (at - i) / fade);
  const heardMs = (at / rate) * 1000;
  return {
    samples: samples.subarray(0, at),
    rate,
    cues: cues.filter(({ startMs }) => startMs < heardMs).slice(0, MAX_SOUND_CUES),
    cut: !fits(rate),
  };
}
