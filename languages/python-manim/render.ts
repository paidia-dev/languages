/**
 * Draws a film, the package's own kind of item (`./films.py` records it), in the frame of a package's
 * renderer (the framework's D13, D273). ManimGX's player draws it with WebGPU. The controls are this file's:
 * the player's own are pictures on the canvas, which no keyboard or screen reader finds, so they are drawn
 * at no size (`NO_SIZE`).
 *
 * - A film plays once by itself when it is first in sight. One with sound waits for a press, and so does every film
 *   where the reader wants less motion: it stands on its last picture that has something on it.
 * - It is drawn while it plays and in sight, and else only when it changes.
 * - The frame has no network: the player, its module and a font are in this module (`./build.ts`).
 *
 * The words are English, as those of the program's errors are, and marked as such for a screen reader.
 */
import start, { init, Player } from "manimgx-player";
import { FONT, MODULE } from "manimgx-player/held";

/** The item's data. Times are in seconds. */
interface Film {
  /** The scene in a sentence: its name, the film's length, and what the program says of it. */
  alt: string;
  seconds: number;
  /** The end of the last play that left something on the picture. */
  last: number;
  width: number;
  height: number;
  /** What ManimGX recorded, deflated, in base64. */
  take: string;
  sound: boolean;
  /** From when to when each caption is shown. */
  captions: [from: number, to: number, text: string][];
}

interface Host {
  resize(): void;
}

const NO_GPU =
  "This browser cannot draw it: that needs WebGPU, which Chrome and Edge have from version 113, Safari from version 26, and Firefox on Windows and newer Macs from version 145.";
const LOST =
  "The browser took the graphics device away, so it has stopped. Run the program again to see it.";

/**
 * The greatest height of the picture, in pixels. With the controls, also a finger's, and a caption the film is then no
 * higher than an output is before it scrolls in itself (504 px, the page's `--pg-output-max-height`).
 */
const HIGHEST = 432;
const CAPTION = 32;

/** How many pixels a point of the player's own controls has. */
const NO_SIZE = 0.001;

const STYLE = `
:root { overflow: hidden; color: var(--pg-fg); background: var(--pg-bg); font: 14px/1.5 var(--pg-font, system-ui); }
.film { margin: 0 auto; }
canvas { display: block; width: 100%; cursor: pointer; }
.bar { display: flex; align-items: center; gap: 8px; min-height: 28px; margin-top: 8px; }
button { flex: none; display: inline-grid; place-items: center; box-sizing: border-box; width: 36px; height: 28px; padding: 0;
  border: 1px solid var(--pg-border, currentColor); border-radius: min(var(--pg-radius, 8px), 8px); color: inherit; background: none; cursor: pointer; }
button:hover { background: color-mix(in oklab, currentColor 8%, transparent); }
input { flex: 1 1 8em; min-width: 0; min-height: 24px; margin: 0; accent-color: var(--pg-accent); cursor: pointer; }
:is(button, input):focus-visible { outline: 2px solid var(--pg-accent, currentColor); outline-offset: 1px; }
svg { width: 16px; height: 16px; fill: currentColor; }
.time { flex: none; font-variant-numeric: tabular-nums; }
.caption { margin: 8px 0 0; text-align: center; }
.said { margin: 0; }
@media (pointer: coarse) { button { width: 44px; height: 44px; } }
`;

const PLAY = "M4 2.5v11l9-5.5z";
const PAUSE = "M4 3h3v10H4zM9 3h3v10H9z";
const AGAIN = "M8 3V.5L3.5 4 8 7.5V5a4 4 0 1 1-4 4H2a6 6 0 1 0 6-6z";

function make<K extends keyof HTMLElementTagNameMap>(
  name: K,
  attributes: Record<string, string>,
  ...children: Node[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  element.append(...children);
  return element;
}

function icon(): { svg: SVGSVGElement; draw(path: string): void } {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  svg.append(path);
  return { svg, draw: (d) => path.setAttribute("d", d) };
}

/**
 * Gives the document the scheme that its ink is for. It is not told the page's, and the browser paints white behind a
 * light document on a dark page, where the ink is light.
 */
function dress(): void {
  const root = document.documentElement;
  const context = new OffscreenCanvas(1, 1).getContext("2d");
  if (!context) return;
  context.fillStyle = getComputedStyle(root).color;
  context.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
  root.style.colorScheme = 0.3 * red + 0.6 * green + 0.1 * blue > 128 ? "dark" : "light";
}

const bytesOf = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function inflated(text: string): Promise<Uint8Array> {
  const stream = new Blob([bytesOf(text)]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Starts the player's module on the browser's graphics device. `onLost` hears when that is gone. */
async function startPlayer(onLost: () => void): Promise<void> {
  // The player asks for the device by itself, and does not say when it goes.
  const { requestDevice } = GPUAdapter.prototype;
  GPUAdapter.prototype.requestDevice = async function (descriptor) {
    const device = await requestDevice.call(this, descriptor);
    void device.lost.then(onLost);
    return device;
  };
  await start({ module_or_path: await inflated(MODULE) });
  await init([bytesOf(FONT)]);
}

/** "1:05", or "0:03.2" of a film of a few seconds. */
function clock(seconds: number, whole: number): string {
  const digits = whole < 10 ? 1 : 0;
  // 2.9999 s is a rounding error of 3 s.
  const told = Math.floor((seconds + 0.001) * 10 ** digits) / 10 ** digits;
  const minutes = Math.floor(told / 60);
  return `${minutes}:${(told - minutes * 60).toFixed(digits).padStart(digits ? 4 : 2, "0")}`;
}

/** How far an arrow key goes: one, two or five times a power of ten, some hundred steps in the film. */
function stepOf(seconds: number): number {
  const least = Math.max(0.01, seconds / 100);
  const ten = 10 ** Math.floor(Math.log10(least));
  return ten * ([1, 2, 5].find((n) => n * ten >= least) ?? 10);
}

export async function render(film: Film, element: HTMLElement, host: Host): Promise<void> {
  element.lang = "en";
  element.dir = "ltr";
  const say = (text: string) => {
    element.replaceChildren(
      make("style", {}, new Text(STYLE)),
      make("p", { class: "said", role: "status" }, new Text(`${film.alt} ${text}`)),
    );
    dress();
    host.resize();
  };
  if (!(await navigator.gpu?.requestAdapter())) return say(NO_GPU);

  const { seconds } = film;
  const canvas = make("canvas", { role: "img", "aria-label": film.alt });
  canvas.style.aspectRatio = `${film.width} / ${film.height}`;
  const toggleIcon = icon();
  const toggle = make("button", { type: "button" }, toggleIcon.svg);
  const againIcon = icon();
  againIcon.draw(AGAIN);
  const again = make(
    "button",
    { type: "button", "aria-label": "Start again", title: "Start again" },
    againIcon.svg,
  );
  const slider = make("input", {
    type: "range",
    min: "0",
    max: String(seconds),
    step: "any",
    "aria-label": "Position in the animation",
  });
  const time = make("span", { class: "time", "aria-hidden": "true" });
  const caption = make("p", { class: "caption" });
  const box = make(
    "div",
    { class: "film" },
    canvas,
    ...(film.captions.length > 0 ? [caption] : []),
    make("div", { class: "bar" }, toggle, again, slider, time),
  );
  const highest = film.captions.length > 0 ? HIGHEST - CAPTION : HIGHEST;
  box.style.maxWidth = `${Math.round((highest * film.width) / film.height)}px`;
  element.replaceChildren(make("style", {}, new Text(STYLE)), box);
  dress();
  /** Keeps room for the longest caption, so that the controls stand still. */
  const reserve = () => {
    if (film.captions.length === 0) return;
    const { textContent } = caption;
    caption.style.minHeight = "";
    const heights = film.captions.map(([, , text]) => {
      caption.textContent = text;
      return caption.offsetHeight;
    });
    caption.style.minHeight = `${Math.max(...heights)}px`;
    caption.textContent = textContent;
  };
  reserve();
  host.resize();

  let player: Player | undefined;
  let at = 0;
  let playing = false;
  let inSight = false;
  let frame = 0;

  /** The controls as the film stands. */
  const tell = () => {
    slider.value = String(at);
    time.textContent = `${clock(at, seconds)} / ${clock(seconds, seconds)}`;
    slider.setAttribute("aria-valuetext", `${clock(at, seconds)} of ${clock(seconds, seconds)}`);
    const said = film.captions
      .filter(([from, to]) => from <= at && at < to)
      .map(([, , text]) => text);
    if (caption.textContent !== said.join("\n")) caption.textContent = said.join("\n");
    toggleIcon.draw(playing ? PAUSE : PLAY);
    toggle.setAttribute("aria-label", playing ? "Pause" : "Play");
    toggle.title = playing ? "Pause" : "Play";
  };
  /** Draws the picture at `at`, and stands there. */
  const still = () => {
    if (!player) return;
    player.pause();
    player.time = at;
    player.draw();
  };
  const step = () => {
    if (!player) return;
    // The film may be shorter here than what was recorded, whose last picture may last for hours.
    at = Math.min(player.time, seconds);
    if (at >= seconds) stand();
    else {
      player.draw();
      frame = requestAnimationFrame(step);
    }
    tell();
  };
  /** Sets the player going, if the film plays and can be seen. */
  const go = () => {
    cancelAnimationFrame(frame);
    if (!player) return;
    if (!playing || !inSight || document.hidden) return still();
    player.time = at;
    player.play();
    frame = requestAnimationFrame(step);
  };
  function stand() {
    playing = false;
    go();
    tell();
  }
  const play = () => {
    if (at >= seconds) at = 0;
    playing = true;
    go();
    tell();
  };
  const seek = (to: number) => {
    at = Math.min(seconds, Math.max(0, to));
    if (at >= seconds) playing = false;
    go();
    tell();
  };
  const turn = () => (playing ? stand() : play());

  toggle.onclick = canvas.onclick = turn;
  again.onclick = () => {
    at = 0;
    play();
  };
  slider.oninput = () => seek(slider.valueAsNumber);
  const by = stepOf(seconds);
  document.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const { key } = event;
    if (key === " ") {
      // A button in focus is pressed by it.
      if (event.target instanceof HTMLButtonElement) return;
      turn();
    } else if (key === "ArrowLeft" || key === "ArrowDown") seek(at - by);
    else if (key === "ArrowRight" || key === "ArrowUp") seek(at + by);
    else if (key === "Home") seek(0);
    else if (key === "End") seek(seconds);
    else return;
    event.preventDefault();
  });

  const fit = () => {
    const width = Math.round(canvas.clientWidth * devicePixelRatio);
    const height = Math.round(canvas.clientHeight * devicePixelRatio);
    if (!player || width === 0 || (canvas.width === width && canvas.height === height)) return;
    reserve();
    canvas.width = width;
    canvas.height = height;
    player.resize(width, height, NO_SIZE);
    if (!playing) still();
  };
  const stands = film.sound || matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (stands) at = film.last;
  tell();

  /** Once the film is first in sight: a page may have many, and each takes a graphics device. */
  const prepare = async () => {
    try {
      const take = inflated(film.take);
      await startPlayer(() => {
        cancelAnimationFrame(frame);
        player = undefined;
        say(LOST);
      });
      canvas.width = Math.round(canvas.clientWidth * devicePixelRatio);
      canvas.height = Math.round(canvas.clientHeight * devicePixelRatio);
      const made = new Player(canvas, 0, false, false);
      made.resize(canvas.width, canvas.height, NO_SIZE);
      made.feed(await take);
      player = made;
      new ResizeObserver(fit).observe(canvas);
      if (stands || at > 0) go();
      else play();
    } catch (error) {
      say(`It could not be drawn: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  let prepared = false;
  new IntersectionObserver((entries) => {
    inSight = entries.at(-1)?.isIntersecting ?? false;
    if (inSight && !prepared) {
      prepared = true;
      void prepare();
    } else if (playing) go();
  }).observe(canvas);
  document.addEventListener("visibilitychange", () => {
    if (playing) go();
  });
}
