/**
 * What this package uses of alphaTab and of its language server. The libraries are no packages of the npm
 * lock: modules/languages/alphatex.nix fetches them, so `tsc` knows them by this file alone.
 */
declare module "@coderline/alphatab" {
  export class Settings {
    readonly display: {
      readonly resources: { readonly engravingSettings: { readonly musicFontSize: number } };
    };
    fillFromJson(json: object): void;
  }

  export class RenderEngineFactory {
    constructor(supportsWorkers: boolean, createCanvas: () => unknown);
  }
  export const Environment: { readonly renderEngines: Map<string, RenderEngineFactory> };

  export namespace model {
    interface Color {
      readonly rgba: string;
    }
    const MusicFontSymbol: Record<string, string | number>;
    interface Note {
      /** The pitch as MIDI counts it, or which part of a drum kit is played. */
      readonly realValue: number;
    }
    interface Beat {
      readonly index: number;
      readonly voice: { readonly bar: { readonly staff: { readonly track: { name: string } } } };
      readonly notes: Note[];
      readonly isRest: boolean;
      readonly lyrics: string[] | null;
      /** Both in ticks, 960 of a quarter note; the start counts from that of the bar. */
      readonly playbackStart: number;
      readonly playbackDuration: number;
    }
    interface Bar {
      readonly voices: { readonly beats: Beat[] }[];
    }
    interface MasterBar {
      readonly index: number;
      readonly tempoAutomations: { value: number }[];
    }
    interface Score {
      readonly title: string;
      readonly music: string;
      readonly tempo: number;
      readonly masterBars: MasterBar[];
      readonly tracks: {
        readonly index: number;
        readonly name: string;
        readonly playbackInfo: { readonly primaryChannel: number };
        readonly staves: { readonly bars: Bar[] }[];
      }[];
    }
  }

  export namespace platform {
    /** The canvas of alphaTab's SVG engine. alphaTab's own types leave it out. */
    class SvgCanvas {
      readonly buffer: { append(text: string): void };
      readonly scale: number;
      readonly color: model.Color;
      readonly settings: Settings;
    }
  }

  export namespace importer {
    interface Location {
      readonly line: number;
      readonly col: number;
    }
    interface AlphaTexDiagnostic {
      /** 0 a hint, 1 a warning, 2 an error. */
      readonly severity: number;
      readonly start?: Location;
      readonly end?: Location;
      readonly code: number;
      readonly message: string;
    }
    class AlphaTexErrorWithDiagnostics extends Error {
      iterateDiagnostics(): Iterable<AlphaTexDiagnostic>;
    }
    class AlphaTexImporter {
      recordSourceNodes: boolean;
      readonly state: {
        readonly beatNodes?: Map<
          model.Beat,
          { readonly start?: Location; readonly end?: Location }
        >;
      };
      initFromString(tex: string, settings: Settings): void;
      readScore(): model.Score;
    }
  }

  export namespace rendering {
    interface Part {
      readonly y: number;
      readonly height: number;
      readonly firstMasterBarIndex: number;
      readonly lastMasterBarIndex: number;
      readonly renderResult: unknown;
    }
    interface Event<T> {
      on(listener: (value: T) => void): void;
    }
    interface Bounds {
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
    }
    interface BeatBounds {
      readonly beat: model.Beat;
      /** Up to the next beat, as high as the staff. */
      readonly realBounds: Bounds;
      readonly notes: { readonly noteHeadBounds: Bounds }[] | null;
    }
    class ScoreRenderer {
      constructor(settings: Settings);
      width: number;
      readonly error: Event<Error>;
      readonly partialRenderFinished: Event<Part>;
      renderScore(score: model.Score, tracks: number[]): void;
      readonly boundsLookup: {
        readonly staffSystems: {
          readonly bars: {
            readonly index: number;
            /** One for each staff. */
            readonly bars: { readonly beats: BeatBounds[] }[];
          }[];
        }[];
      } | null;
    }
  }

  export namespace midi {
    const MidiFileFormat: { readonly MultiTrack: number };
    interface MidiEvent {
      /** The number of its track. */
      readonly track: number;
    }
    /** The start or the end of a note, or a bend in it. */
    class NoteEvent implements MidiEvent {
      readonly track: number;
    }
    class MidiFile {
      format: number;
      /** Those of all tracks, in the order in which they come. */
      readonly events: MidiEvent[];
      addEvent(event: MidiEvent): void;
      toBinary(): Uint8Array<ArrayBuffer>;
    }
    class AlphaSynthMidiFileHandler {
      constructor(file: MidiFile);
    }
    /** The time in which the same beats are heard, in ticks from the start of its bar. */
    interface Slice {
      readonly start: number;
      readonly nextBeat: Slice | null;
      readonly highlightedBeats: { readonly beat: model.Beat; readonly playbackStart: number }[];
    }
    class MidiFileGenerator {
      constructor(score: model.Score, settings: Settings, handler: AlphaSynthMidiFileHandler);
      generate(): void;
      readonly tickLookup: {
        /** A bar that is repeated is there each time that it is played. */
        readonly masterBars: {
          readonly start: number;
          readonly endTime: number;
          readonly firstBeat: Slice | null;
        }[];
        tickToTime(tick: number): number;
      };
    }
  }

  export namespace synth {
    class AudioExportOptions {
      sampleRate: number;
      metronomeVolume: number;
    }
    class AlphaSynthAudioExporter {
      constructor(options: AudioExportOptions);
      loadSoundFont(font: Uint8Array): void;
      loadMidiFile(file: midi.MidiFile): void;
      setup(): void;
      /** The next samples, of the left and the right channel in turn; none after the end. */
      render(milliseconds: number): { readonly samples: Float32Array } | undefined;
    }
  }

  export namespace exporter {
    class Gp7Exporter {
      export(score: model.Score): Uint8Array<ArrayBuffer>;
    }
  }
}

declare module "@coderline/alphatab-language-server" {
  export const textMateGrammar: object;
}

declare module "@coderline/alphatab-language-server/server/browser" {
  export function startWebWorkerLanguageServer(reader: MessagePort, writer: MessagePort): void;
}
