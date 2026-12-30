/**
 * What `./render.ts` uses of ManimGX's player for a page, as `./build.ts` takes it out of the wheel:
 * the glue that wasm-bindgen wrote, and as text in base64 the module, deflated, and a font.
 */
declare module "manimgx-player" {
  /** Starts the module. */
  export default function start(options: { module_or_path: Uint8Array }): Promise<unknown>;
  /** Brings the graphics device up, and takes the fonts of the player's own controls. */
  export function init(fonts: Uint8Array[]): Promise<void>;
  /** A player on a canvas; its times are in seconds. */
  export class Player {
    constructor(canvas: HTMLCanvasElement, time: number, playing: boolean, mac: boolean);
    /** The place in the film: while it plays, it goes on by itself. */
    time: number;
    /** Takes in a part of a recorded film. */
    feed(bytes: Uint8Array): void;
    /** The canvas's size in pixels of the screen, and how many of them a point of the controls has. */
    resize(width: number, height: number, scale: number): void;
    play(): void;
    pause(): void;
    draw(): void;
  }
}

declare module "manimgx-player/held" {
  export const MODULE: string;
  export const FONT: string;
}
