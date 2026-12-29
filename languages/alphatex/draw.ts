/**
 * The score as pictures, one for each page of music, so that a long piece is no picture that is too large, and
 * where each beat stands in them.
 *
 * alphaTab writes notes as letters of a music font, and a picture in a page can load no font. So this gives it
 * a canvas that draws the outlines of those letters, which build.ts takes from the font.
 */
import type { PictureArea } from "@paidia/protocol";
import {
  Environment,
  type model,
  platform,
  RenderEngineFactory,
  rendering,
  Settings,
} from "@coderline/alphatab";

/** For each letter how far on the next one stands, and its outline, in thousandths of the font's size. */
export type Letters = Record<number, [advance: number, outline: string]>;
declare const __LETTERS__: Letters;
const LETTERS = __LETTERS__;

/** The size of a page of music in CSS pixels, with notes as large as alphaTab draws them for a page. */
const WIDTH = 600;
const HEIGHT = 1200;
const INK = "currentColor";
const FAINT = "var(--pg-muted, currentColor)";

class Outlines extends platform.SvgCanvas {
  fillMusicFontSymbol(x: number, y: number, size: number, code: number, centred = false): void {
    this.fillMusicFontSymbols(x, y, size, [code], centred);
  }
  fillMusicFontSymbols(x: number, y: number, size: number, codes: number[], centred = false): void {
    const letters = codes.flatMap((code) => (LETTERS[code] ? [LETTERS[code]] : []));
    const { musicFontSize } = this.settings.display.resources.engravingSettings;
    const unit = (this.scale * size * musicFontSize) / 1000;
    const width = letters.reduce((sum, [advance]) => sum + advance, 0) * unit;
    let left = x * this.scale - (centred ? width / 2 : 0);
    for (const [advance, outline] of letters) {
      const place = `translate(${left} ${y * this.scale}) scale(${unit} ${-unit})`;
      this.buffer.append(`<path transform="${place}" fill="${this.color.rgba}" d="${outline}"/>`);
      left += advance * unit;
    }
  }
}
Environment.renderEngines.set("outlines", new RenderEngineFactory(true, () => new Outlines()));

export interface Page {
  svg: string;
  /** The first and the last bar on it, counted from 0. */
  bars: [first: number, last: number];
  /** Where its beats are, on each staff that shows them. */
  beats: { beat: model.Beat; box: PictureArea["box"]; label: string }[];
}

export function draw(score: model.Score): Page[] {
  const settings = new Settings();
  settings.fillFromJson({
    core: { engine: "outlines", enableLazyLoading: false, includeNoteBounds: true },
    display: {
      padding: [8, 0],
      resources: {
        mainGlyphColor: INK,
        secondaryGlyphColor: FAINT,
        staffLineColor: FAINT,
        barSeparatorColor: INK,
        barNumberColor: FAINT,
        scoreInfoColor: INK,
      },
    },
  });
  const pages: (Page & { top: number })[] = [];
  let drawn = "";
  const renderer = new rendering.ScoreRenderer(settings);
  renderer.width = WIDTH;
  renderer.error.on((error) => {
    throw error;
  });
  // The head (the title, the chords, the tuning) and the foot have no bars. Each other part is a line of them.
  renderer.partialRenderFinished.on((part) => {
    const { y, height, firstMasterBarIndex: first, lastMasterBarIndex: last } = part;
    let page = pages.at(-1);
    const full = y + height - (page?.top ?? 0) > HEIGHT;
    if (!page || (full && last >= 0 && page.bars[1] >= 0)) {
      page = { svg: "", bars: [Math.max(0, first), last], beats: [], top: y };
      pages.push(page);
      drawn = "";
    }
    const { top } = page;
    if (last >= 0) page.bars[1] = last;
    const inside = String(part.renderResult).replace(/^<svg[^>]*>|<\/svg>$/g, "");
    drawn += `<g transform="translate(0 ${y - top})">${inside}</g>`;
    const size = `width="${WIDTH}" height="${Math.ceil(y + height - top)}"`;
    // What alphaTab leaves black is ink too.
    page.svg = `<svg xmlns="http://www.w3.org/2000/svg" ${size} fill="${INK}">${drawn}</svg>`;
  });
  renderer.renderScore(
    score,
    score.tracks.map(({ index }) => index),
  );
  const bars = renderer.boundsLookup?.staffSystems.flatMap((system) => system.bars) ?? [];
  for (const { index, bars: staves } of bars) {
    const page = pages.find((one) => index <= one.bars[1]);
    for (const { beat, realBounds: beside, notes } of staves.flatMap(({ beats }) => beats)) {
      // From just before a beat to the next one, as high as the staff and the notes above and below it.
      const heads = [beside, ...(notes ?? []).map((note) => note.noteHeadBounds)];
      const top = Math.min(...heads.map(({ y }) => y));
      const bottom = Math.max(...heads.map(({ y, h }) => y + h));
      const { name } = beat.voice.bar.staff.track;
      page?.beats.push({
        beat,
        box: [beside.x - 4, top - page.top, beside.w, bottom - top],
        label: `${score.tracks.length > 1 && name ? `${name}, ` : ""}bar ${index + 1}, beat ${beat.index + 1}`,
      });
    }
  }
  return pages;
}
