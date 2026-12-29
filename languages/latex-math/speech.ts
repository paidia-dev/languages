/**
 * Speech Rule Engine: a formula in MathML as the words that a screen reader says, and as Braille. It is loaded
 * from the package's files, `sre.js` with a JSON file of rules for each language, which comes at its first use.
 */

/** How a formula is read: a language and a style of the engine. */
export interface Voice {
  locale: string;
  domain?: "clearspeak" | "mathspeak";
  style?: "default" | "brief" | "sbrief";
}

/** A formula in Nemeth Braille, or the signs in it that the engine has no cells for: it leaves them out unsaid. */
export type Braille = { cells: string } | { unknown: string[] };

export interface Speech {
  version: string;
  read(mathml: readonly string[], voice: Voice): Promise<string[]>;
  braille(mathml: readonly string[]): Promise<Braille[]>;
}

/** The languages that the engine speaks. */
export const LOCALES = [
  ...["af", "ca", "da", "de", "en", "es", "fr", "hi", "it", "ko", "nb", "nn", "sv"],
] as const;

/** The language of the engine for a page's, `nb` for `no` and `nb-NO`; English where it has none. */
export function localeOf(page = "en"): string {
  const [language = "en"] = page.toLowerCase().split("-");
  const known: readonly string[] = LOCALES;
  return known.includes(language) ? language : language === "no" ? "nb" : "en";
}

export async function loadSpeech(): Promise<Speech> {
  const scope = globalThis as unknown as Record<string, unknown> & {
    importScripts(path: string): void;
    SRE: {
      variables: { VERSION: string };
      engineReady(): Promise<unknown>;
      setupEngine(options: object): Promise<unknown>;
      toSpeech(mathml: string): string;
    };
  };
  // The engine asks for this name to know that it runs in a worker.
  scope["DedicatedWorkerGlobalScope"] ??= class {};
  scope["SREfeature"] = {
    custom: async (locale: string) => (await fetch(`mathmaps/${locale}.json`)).text(),
  };
  scope.importScripts("sre.js");
  const engine = scope.SRE;
  await engine.engineReady();

  /** The engine has one voice at a time: who asks waits for who asked before. */
  let turn: Promise<unknown> = Promise.resolve();
  const say = (mathml: readonly string[], voice: object): Promise<string[]> => {
    const answer = turn.then(async () => {
      await engine.setupEngine({ style: "default", ...voice });
      return mathml.map((one) => engine.toSpeech(one).replace(/\s+/g, " ").trim());
    });
    turn = answer.catch(() => {});
    return answer;
  };
  // The engine knows a hat as `^`, and Temml writes another sign.
  const hats = (mathml: string) => mathml.replaceAll("\u02c6", "^");
  return {
    version: engine.variables.VERSION,
    read: (mathml, voice) =>
      say(
        // A wide space would be read as "empty".
        mathml.map((one) => hats(one).replace(/<mspace[^>]*>/g, '<mspace width="0.33em">')),
        // `punctuation`: a comma where a voice makes a pause.
        { domain: "clearspeak", ...voice, modality: "speech", markup: "punctuation" },
      ),
    braille: async (mathml) => {
      const nemeth = { locale: "nemeth", modality: "braille", domain: "default", markup: "none" };
      const cells = await say(mathml.map(hats), nemeth);
      return Promise.all(
        cells.map(async (all, n) => {
          const signs = new Set(hats(mathml[n] ?? "").replace(/<[^>]*>/g, ""));
          const asked = [...signs].filter((sign) => /[^\s\0-\x7f\u2061-\u2064]/u.test(sign));
          const alone = await say(
            asked.map((sign) => `<math><mi>${sign}</mi></math>`),
            nemeth,
          );
          const unknown = asked.filter((_, i) => !/^[\u2800-\u28ff]+$/.test(alone[i] ?? ""));
          return unknown.length > 0 ? { unknown } : { cells: all };
        }),
      );
    },
  };
}
