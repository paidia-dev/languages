/**
 * The reader's program as WebGL takes it. A fragment shader comes in two forms:
 *
 *   mainImage   as on Shadertoy: `void mainImage(out vec4 fragColor, in vec2 fragCoord)`. The uniforms it reads
 *               (`iTime` and the like) and the `main` that calls it are added here.
 *   main        a whole shader, which declares its own uniforms and its own output.
 *
 * What a shader needs at its top and the reader left out is added to both: the version and the precision. The added
 * lines stand before and after the reader's, so a line of a message is the reader's when `added` is taken from it.
 */

export interface Shader {
  /** What the compiler reads. */
  source: string;
  version: "300 es" | "100";
  /** How many lines of `source` stand before the document's first one. */
  added: number;
  /** The line of the document, from 0, where `mainImage` begins, if the program has that form. */
  image?: number;
  /** Whether it reads the pointer. */
  pointer: boolean;
}

/** What is wrong with a program as a whole: a line of the document, from 0. */
export interface Fault {
  line: number;
  message: string;
}

/** What the program can read of the page, under the names that people know: Shadertoy's, and The Book of Shaders'. */
export const UNIFORMS = {
  time: ["iTime", "u_time", "time"],
  delta: ["iTimeDelta", "u_delta"],
  frame: ["iFrame", "u_frame"],
  resolution: ["iResolution", "u_resolution", "resolution"],
  mouse: ["iMouse", "u_mouse", "mouse"],
} as const;

/** The uniforms that a program with `mainImage` has without declaring them. */
const GIVEN = {
  iResolution: "vec3",
  iTime: "float",
  iTimeDelta: "float",
  iFrame: "int",
  iMouse: "vec4",
};

export const NO_MAIN =
  "A shader needs a function that gives each pixel its colour: `void mainImage(out vec4 fragColor, in vec2 fragCoord)`, or the `void main()` of a whole shader.";

/** The text with blanks in place of its comments: every other character keeps its place. */
export const bare = (text: string): string =>
  text.replace(/\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*/g, (comment) => comment.replace(/[^\n]/g, " "));

const lineAt = (text: string, offset: number) => text.slice(0, offset).split("\n").length - 1;

/** The program made whole, and what is wrong with it whatever the compiler says. */
export function shaderOf(text: string): { shader: Shader; faults: Fault[] } {
  const code = bare(text);
  const faults: Fault[] = [];
  const main = /\bvoid\s+main\s*\(/.test(code);
  const image = main ? -1 : code.search(/\bvoid\s+mainImage\s*\(/);
  if (!main && image < 0) faults.push({ line: 0, message: NO_MAIN });

  // Both directives must come before all else, so they go to the top, and leave an empty line.
  const directive = /^[ \t]*#[ \t]*(version|extension)\b[ \t]*([^\n]*?)[ \t\r]*$/gm;
  const extensions: string[] = [];
  let version: Shader["version"] | undefined;
  let own = text;
  for (const found of code.matchAll(directive)) {
    const [whole, name, value = ""] = found;
    own =
      own.slice(0, found.index) + " ".repeat(whole.length) + own.slice(found.index + whole.length);
    if (name === "extension") extensions.push(whole.trim());
    else if (value === "300 es" || value === "100") version = value;
    else
      faults.push({
        line: lineAt(code, found.index),
        message: `A browser has GLSL ES 3.00 (\`#version 300 es\`) and 1.00 (\`#version 100\`), and no version ${value || "without a number"}.`,
      });
  }
  // The older version has another way to give a colour, and other words.
  version ??= main && /\b(?:gl_FragColor|gl_FragData|varying)\b/.test(code) ? "100" : "300 es";

  const given = Object.entries(GIVEN)
    .filter(([name]) => new RegExp(`\\b${name}\\b`).test(code))
    .filter(([name]) => !new RegExp(`\\buniform\\b[^;]*\\b${name}\\b`).test(code))
    .map(([name, type]) => `uniform ${type} ${name};`);
  const before = [
    `#version ${version}`,
    ...extensions,
    "precision highp float; precision highp int;",
    ...(main || given.length === 0 ? [] : [given.join(" ")]),
    ...(image >= 0 && version === "300 es" ? ["out vec4 pixelColor_;"] : []),
  ];
  const colour = version === "100" ? "gl_FragColor" : "pixelColor_";
  const after =
    image < 0
      ? []
      : [
          "void main() {",
          "  vec4 color = vec4(0.0, 0.0, 0.0, 1.0);",
          "  mainImage(color, gl_FragCoord.xy);",
          `  ${colour} = vec4(color.rgb, 1.0);`,
          "}",
        ];
  const names = UNIFORMS.mouse.join("|");
  return {
    shader: {
      source: [...before, own, ...after, ""].join("\n"),
      version,
      added: before.length,
      ...(image >= 0 && { image: lineAt(code, image) }),
      pointer: new RegExp(`\\b(?:${names})\\b`).test(code),
    },
    faults,
  };
}

/** What the picture shows, in words: the first sentence of the comment that the program begins with, if it has one. */
export function titleOf(text: string): string {
  const comment = /^\s*(?:(?:[ \t]*\/\/[^\n]*\n?)+|\/\*[\s\S]*?\*\/)/.exec(text)?.[0] ?? "";
  const words = comment
    .replace(/^[\s/*]+|[\s/*]+$/gm, " ")
    .replace(/\s+/g, " ")
    .trim();
  const first = /^.*?[.!?](?= |$)/.exec(words)?.[0] ?? words;
  return first === "" ? "A picture, drawn by the program." : first.slice(0, 500);
}
