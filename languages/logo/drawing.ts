/**
 * What jslogo's turtle draws, as an SVG image. Its `CanvasTurtle` draws on the context of a canvas
 * (`CanvasRenderingContext2D`); this is one that keeps the lines, so the picture is sharp at any
 * size. The few commands that need the canvas's pixels (FILL, BITCUT, BITPASTE, PENREVERSE) draw
 * on a real one beside it, and the picture is then that canvas's, as is one of very many lines.
 */

type Matrix = [number, number, number, number, number, number];

/** What `save` keeps. */
interface State {
  matrix: Matrix;
  strokeStyle: string;
  fillStyle: string;
  lineWidth: number;
  font: string;
  globalCompositeOperation: string;
}

/** As many characters of paths as a browser still draws at once. */
const MOST = 1_500_000;

type Box = [number, number, number, number];
const EMPTY: Box = [Infinity, Infinity, -Infinity, -Infinity];

const round = (n: number) => String(Math.round(n * 100) / 100);
/** Text in the SVG, without the characters that XML has no place for, such as most control ones. */
const escaped = (text: string) =>
  text
    .replace(/[^\t\n\r -\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
    .replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

const initial = (): State => ({
  matrix: [1, 0, 0, 1, 0, 0],
  strokeStyle: "#000000",
  fillStyle: "#000000",
  lineWidth: 1,
  font: "10px sans-serif",
  globalCompositeOperation: "source-over",
});

export class Drawing {
  readonly canvas: { width: number; height: number };
  lineCap = "round";
  #state = initial();
  #saved: State[] = [];
  #real: OffscreenCanvasRenderingContext2D | undefined;
  /** Whether the picture is the real canvas's, for what lines cannot say. */
  #pixels = false;
  /** Finished elements, and the characters in them. */
  #elements: string[] = [];
  #length = 0;
  /** The last path of lines, which the next line continues if it looks the same. */
  #open: { look: string; d: string; end: string } | undefined;
  /** The path since `beginPath`. */
  #path = "";
  #start = "";
  #end = "";
  /** What holds the path: left, top, right, bottom. */
  #box: Box = EMPTY;

  /** With `pixels`, a real canvas beside the lines, if the browser has one. */
  constructor(width: number, height: number, pixels = true) {
    this.canvas = { width, height };
    if (pixels && typeof OffscreenCanvas !== "undefined")
      this.#real =
        new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true }) ??
        undefined;
    if (this.#real) this.#real.lineCap = "round";
  }

  // The properties of the canvas's context that the turtle sets.
  get strokeStyle(): string {
    return this.#state.strokeStyle;
  }
  set strokeStyle(color: string) {
    this.#set("strokeStyle", color);
  }
  get fillStyle(): string {
    return this.#state.fillStyle;
  }
  set fillStyle(color: string) {
    this.#set("fillStyle", color);
  }
  get lineWidth(): number {
    return this.#state.lineWidth;
  }
  set lineWidth(width: number) {
    this.#set("lineWidth", width);
  }
  get font(): string {
    return this.#state.font;
  }
  set font(font: string) {
    this.#set("font", font);
  }
  get globalCompositeOperation(): string {
    return this.#state.globalCompositeOperation;
  }
  set globalCompositeOperation(operation: string) {
    this.#set("globalCompositeOperation", operation);
  }

  /** A canvas ignores a colour or a font it does not know, so its own answer is kept. */
  #set<K extends keyof State>(name: K, value: State[K]): void {
    this.#state[name] = value;
    if (!this.#real) return;
    const real = this.#real as unknown as State;
    real[name] = value;
    this.#state[name] = real[name];
  }

  save(): void {
    this.#saved.push({ ...this.#state });
    this.#real?.save();
  }
  restore(): void {
    this.#state = this.#saved.pop() ?? this.#state;
    this.#real?.restore();
  }

  setTransform(...matrix: Matrix): void {
    this.#state.matrix = matrix;
    this.#real?.setTransform(...matrix);
  }
  #transform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    const [A, B, C, D, E, F] = this.#state.matrix;
    this.#state.matrix = [
      A * a + C * b,
      B * a + D * b,
      A * c + C * d,
      B * c + D * d,
      A * e + C * f + E,
      B * e + D * f + F,
    ];
  }
  translate(x: number, y: number): void {
    this.#transform(1, 0, 0, 1, x, y);
    this.#real?.translate(x, y);
  }
  scale(x: number, y: number): void {
    this.#transform(x, 0, 0, y, 0, 0);
    this.#real?.scale(x, y);
  }
  rotate(angle: number): void {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    this.#transform(cos, sin, -sin, cos, 0, 0);
    this.#real?.rotate(angle);
  }
  /** A point on the canvas, which the path's box grows to hold, with what is `around` it. */
  #at(x: number, y: number, around = 0): string {
    const [a, b, c, d, e, f] = this.#state.matrix;
    const [X, Y] = [a * x + c * y + e, b * x + d * y + f];
    const [left, top, right, bottom] = this.#box;
    this.#box = [
      Math.min(left, X - around),
      Math.min(top, Y - around),
      Math.max(right, X + around),
      Math.max(bottom, Y + around),
    ];
    return `${round(X)} ${round(Y)}`;
  }
  /** Whether no part of the path is on the canvas. */
  #outside(width: number): boolean {
    const [left, top, right, bottom] = this.#box;
    return (
      right < -width ||
      bottom < -width ||
      left > this.canvas.width + width ||
      top > this.canvas.height + width
    );
  }

  beginPath(): void {
    this.#box = EMPTY;
    this.#path = "";
    this.#start = "";
    this.#end = "";
    this.#real?.beginPath();
  }
  moveTo(x: number, y: number): void {
    this.#move(this.#at(x, y));
    this.#real?.moveTo(x, y);
  }
  #move(to: string): void {
    this.#path += `M${to}`;
    this.#start = to;
    this.#end = to;
  }
  lineTo(x: number, y: number): void {
    this.#line(this.#at(x, y));
    this.#real?.lineTo(x, y);
  }
  /** A line to a point; the first point of a path has none to it. */
  #line(to: string): void {
    if (this.#path === "") this.#move(to);
    else if (to !== this.#end || this.#end === this.#start) this.#path += `L${to}`;
    this.#end = to;
  }
  arc(x: number, y: number, radius: number, from: number, to: number, back = false): void {
    this.#real?.arc(x, y, radius, from, to, back);
    const [a, b, c, d] = this.#state.matrix;
    const [wide, high] = [radius * Math.hypot(a, b), radius * Math.hypot(c, d)];
    this.#at(x, y, Math.max(wide, high));
    const full = 2 * Math.PI;
    // As the canvas has it: from one angle to the other in the direction given, once round at most.
    let turn = back ? from - to : to - from;
    turn = turn >= full ? full : ((turn % full) + full) % full;
    const on = (angle: number) =>
      this.#at(x + radius * Math.cos(angle), y + radius * Math.sin(angle));
    this.#line(on(from));
    // In two parts, since an SVG arc back to its start is nothing.
    const sweep = a * d - b * c > 0 === back ? 0 : 1;
    for (const part of [turn / 2, turn]) {
      this.#end = on(back ? from - part : from + part);
      this.#path += `A${round(wide)} ${round(high)} 0 0 ${sweep} ${this.#end}`;
    }
  }
  closePath(): void {
    if (this.#path !== "") this.#path += "Z";
    this.#end = this.#start;
    this.#real?.closePath();
  }

  /** The colour to draw with: erasing shows what is under the canvas, which is white. */
  #color(style: string): string {
    if (this.#state.globalCompositeOperation === "difference") this.#needPixels("PENREVERSE");
    return this.#state.globalCompositeOperation === "destination-out" ? "#ffffff" : style;
  }

  stroke(): void {
    this.#real?.stroke();
    if (this.#path === "") return;
    const [a, b, c, d] = this.#state.matrix;
    const width = this.#state.lineWidth * Math.sqrt(Math.abs(a * d - b * c));
    if (this.#outside(width)) return;
    const look = `stroke="${escaped(this.#color(this.#state.strokeStyle))}" stroke-width="${round(width)}"`;
    if (this.#open?.look !== look) {
      this.#close();
      this.#open = { look, d: "", end: "" };
    }
    const open = this.#open as { look: string; d: string; end: string };
    // A line that starts where the last one ended continues it.
    const begins = `M${this.#start}`;
    const path =
      open.end === this.#start && this.#path.startsWith(begins)
        ? this.#path.slice(begins.length)
        : this.#path;
    open.d += path;
    open.end = this.#end;
    this.#length += path.length;
    if (open.d.length > 50_000) this.#close();
  }
  #close(): void {
    if (this.#open)
      this.#elements.push(`<path fill="none" ${this.#open.look} d="${this.#open.d}"/>`);
    this.#open = undefined;
  }
  #add(element: string): void {
    this.#close();
    this.#elements.push(element);
    this.#length += element.length;
  }
  fill(): void {
    this.#real?.fill();
    if (this.#path !== "" && !this.#outside(0))
      this.#add(
        `<path fill="${escaped(this.#color(this.#state.fillStyle))}" fill-rule="nonzero" d="${this.#path}"/>`,
      );
  }

  clearRect(x: number, y: number, width: number, height: number): void {
    this.#real?.clearRect(x, y, width, height);
    // The turtle only ever clears all of it.
    this.#open = undefined;
    this.#elements = [];
    this.#length = 0;
    this.#pixels = false;
  }
  fillRect(x: number, y: number, width: number, height: number): void {
    this.#real?.fillRect(x, y, width, height);
    this.#add(
      `<rect x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}" fill="${escaped(this.#state.fillStyle)}"/>`,
    );
  }
  fillText(text: string, x: number, y: number): void {
    this.#real?.fillText(text, x, y);
    const [, size = "10", family = "sans-serif"] = /^([\d.]+)px (.*)$/.exec(this.#state.font) ?? [];
    const matrix = this.#state.matrix.map((n) => Math.round(n * 1e4) / 1e4).join(" ");
    this.#add(
      `<text xml:space="preserve" transform="matrix(${matrix})" x="${round(x)}" y="${round(y)}" font-size="${size}" font-family="${escaped(family)}" fill="${escaped(this.#color(this.#state.fillStyle))}">${escaped(text)}</text>`,
    );
  }

  #needPixels(command: string): OffscreenCanvasRenderingContext2D {
    if (!this.#real) throw new Error(`${command} needs a canvas, which this browser lacks here`);
    this.#pixels = true;
    return this.#real;
  }
  /** Fills the area of one colour around a point (`turtle.js` calls it for FILL). */
  floodFill(x: number, y: number): void {
    const { width, height } = this.canvas;
    const at = Math.floor(x) + Math.floor(y) * width;
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const real = this.#needPixels("FILL");
    // The colour as the canvas's bytes have it.
    const dot = new OffscreenCanvas(1, 1).getContext("2d");
    if (!dot) return;
    dot.fillStyle = this.#state.fillStyle;
    dot.fillRect(0, 0, 1, 1);
    const [color = 0] = new Uint32Array(dot.getImageData(0, 0, 1, 1).data.buffer);
    const image = real.getImageData(0, 0, width, height);
    const pixels = new Uint32Array(image.data.buffer);
    const under = pixels[at];
    if (under === color) return;
    const todo = [at];
    for (let i = todo.pop(); i !== undefined; i = todo.pop()) {
      if (pixels[i] !== under) continue;
      pixels[i] = color;
      if (i % width > 0) todo.push(i - 1);
      if (i % width < width - 1) todo.push(i + 1);
      if (i >= width) todo.push(i - width);
      if (i < pixels.length - width) todo.push(i + width);
    }
    real.putImageData(image, 0, 0);
  }
  getImageData(x: number, y: number, width: number, height: number): ImageData {
    return this.#needPixels("BITCUT").getImageData(x, y, width, height);
  }
  putImageData(image: ImageData, x: number, y: number): void {
    this.#needPixels("BITPASTE").putImageData(image, x, y);
  }

  /** Whether anything is drawn but a white background. */
  get drawn(): boolean {
    return (
      this.#pixels ||
      this.#open !== undefined ||
      this.#elements.length > 1 ||
      !this.#elements[0]?.includes('fill="#ffffff"')
    );
  }

  /** The picture, with another drawing on it: the turtle. */
  async svg(over?: Drawing): Promise<string> {
    const { width, height } = this.canvas;
    this.#close();
    if (over) over.#close();
    let content = this.#elements.join("");
    if (this.#real && (this.#pixels || this.#length > MOST)) {
      const png = await (this.#real.canvas as OffscreenCanvas).convertToBlob({ type: "image/png" });
      const bytes = new Uint8Array(await png.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000)
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      // What was erased is transparent there, and under the canvas it is white.
      content = `<rect width="${width}" height="${height}" fill="#ffffff"/><image width="${width}" height="${height}" href="data:image/png;base64,${btoa(binary)}"/>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" stroke-linecap="round" stroke-linejoin="round">${content}${over ? over.#elements.join("") : ""}</svg>`;
  }
}
