/**
 * Draws a shader with WebGL: one large triangle covers the picture, and the shader gives each pixel its colour. Each
 * picture gets the time, the size and the pointer by the uniforms that the shader declares.
 */
import type { Canvas } from "@paidia/worker";
import { type Shader, UNIFORMS } from "./program.ts";

/** Its size in CSS pixels. */
export const SIZE = { width: 720, height: 405 };

const corners = (version: Shader["version"]) =>
  version === "100"
    ? "attribute vec2 corner; void main() { gl_Position = vec4(corner, 0.0, 1.0); }"
    : "#version 300 es\nin vec2 corner; void main() { gl_Position = vec4(corner, 0.0, 1.0); }";

type GL = WebGLRenderingContext | WebGL2RenderingContext;

/**
 * WebGL 2 for GLSL ES 3.00. An older shader gets WebGL 1, which alone has the extensions that such shaders ask for, as
 * `fwidth` does, and has them once each is asked for here too.
 */
function contextOf(canvas: OffscreenCanvas, { source, version }: Shader): GL | undefined {
  const settings = { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true };
  const kind = version === "100" ? "webgl" : "webgl2";
  const gl = canvas.getContext(kind, settings) as GL | null;
  for (const [, name = ""] of source.matchAll(/^[ \t]*#[ \t]*extension[ \t]+GL_(\w+)/gm))
    gl?.getExtension(name);
  return gl ?? undefined;
}

function compiled(gl: GL, type: GLenum, source: string): WebGLShader {
  const shader = gl.createShader(type) as WebGLShader;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

/**
 * What the browser's own compiler says of the shader: its log, empty where it takes the shader. `undefined`: this
 * browser gives a program no WebGL here. A page's canvas is asked for only after this.
 */
export function browserLog(program: Shader): string | undefined {
  const gl = contextOf(new OffscreenCanvas(1, 1), program);
  if (!gl) return undefined;
  try {
    const shader = compiled(gl, gl.FRAGMENT_SHADER, program.source);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) || gl.isContextLost()) return "";
    return (
      gl.getShaderInfoLog(shader) || "ERROR: 0:1: '' : the browser's compiler refuses the program"
    );
  } finally {
    // A browser has few of these at a time.
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

/** Why there is no further picture: the shader needs none, the browser took the card away, or it cannot run it. */
export type End = "still" | "lost" | { refused: string };

/**
 * Draws picture after picture until the reader stops it. A shader that reads neither the time nor the pointer has one
 * picture, and ends. `start` is the time of the first picture, in seconds.
 */
export async function draw(canvas: Canvas, shader: Shader, start: number): Promise<End> {
  const { surface } = canvas;
  const gl = contextOf(surface, shader);
  if (!gl) return "lost";
  const program = gl.createProgram() as WebGLProgram;
  gl.attachShader(program, compiled(gl, gl.VERTEX_SHADER, corners(shader.version)));
  gl.attachShader(program, compiled(gl, gl.FRAGMENT_SHADER, shader.source));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    return gl.isContextLost() ? "lost" : { refused: gl.getProgramInfoLog(program) ?? "" };
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  /** The uniforms that the shader reads, by the name that it gives them. */
  const reads = new Map<string, { at: WebGLUniformLocation; type: GLenum }>();
  for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
    const { name, type } = gl.getActiveUniform(program, i) as WebGLActiveInfo;
    const at = gl.getUniformLocation(program, name);
    if (at) reads.set(name, { at, type });
  }
  /** Gives a uniform as many of the values as its type has. */
  const set = (names: readonly string[], values: number[]) => {
    for (const name of names) {
      const { at, type } = reads.get(name) ?? {};
      if (at === undefined) continue;
      if (type === gl.FLOAT) gl.uniform1f(at, values[0] ?? 0);
      else if (type === gl.INT) gl.uniform1i(at, values[0] ?? 0);
      else if (type === gl.FLOAT_VEC2) gl.uniform2fv(at, values.slice(0, 2));
      else if (type === gl.FLOAT_VEC3) gl.uniform3fv(at, values.slice(0, 3));
      else if (type === gl.FLOAT_VEC4) gl.uniform4fv(at, values.slice(0, 4));
    }
  };
  const { time, delta, frame, resolution, mouse } = UNIFORMS;
  const moves = [...time, ...delta, ...frame, ...mouse].some((name) => reads.has(name));

  // As on Shadertoy: the place, then where it was pressed, which is negative once it is let go.
  const pointer = { x: 0, y: 0, fromX: 0, fromY: 0, down: false };
  canvas.listen((event) => {
    if (event.type !== "pointer") return;
    pointer.x = event.x;
    pointer.y = canvas.height - event.y;
    const down = event.buttons > 0;
    if (down && !pointer.down) [pointer.fromX, pointer.fromY] = [pointer.x, pointer.y];
    pointer.down = down;
  });

  let count = 0;
  let before = 0;
  const picture = (ms: number): boolean => {
    const { width, height } = surface;
    const scale = width / canvas.width;
    const sign = pointer.down ? scale : -scale;
    gl.viewport(0, 0, width, height);
    set(time, [start + ms / 1000]);
    set(delta, [(ms - before) / 1000]);
    set(frame, [count]);
    set(resolution, [width, height, 1]);
    set(mouse, [pointer.x * scale, pointer.y * scale, pointer.fromX * sign, pointer.fromY * sign]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // The one picture of a page without a canvas is waited for: what takes too long is known only then.
    if (!canvas.live) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    before = ms;
    count++;
    // A page without a canvas takes the picture once this goes on, inside `animate`.
    return !canvas.live || (moves && !gl.isContextLost());
  };
  try {
    await canvas.animate(picture);
  } catch (error) {
    // There is no picture to take from a card that is gone.
    if (!gl.isContextLost()) throw error;
  }
  return gl.isContextLost() ? "lost" : "still";
}
