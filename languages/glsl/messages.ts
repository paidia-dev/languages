/**
 * The messages of a GLSL compiler as diagnostics. The browser's compiler and Khronos' glslang both write them as the
 * first compiler of the language did: `ERROR: 0:5: 'x' : undeclared identifier`; glslang adds the column.
 */
import type { Diagnostic } from "@paidia/worker";
import { bare, type Shader } from "./program.ts";

/** What glslang's parser calls the signs of the language. */
const SIGNS: Record<string, string> = {
  AMPERSAND: "&",
  BANG: "!",
  COLON: ":",
  COMMA: ",",
  DASH: "-",
  DOT: ".",
  EQUAL: "=",
  LEFT_ANGLE: "<",
  LEFT_BRACE: "{",
  LEFT_BRACKET: "[",
  LEFT_PAREN: "(",
  PERCENT: "%",
  PLUS: "+",
  QUESTION: "?",
  RIGHT_ANGLE: ">",
  RIGHT_BRACE: "}",
  RIGHT_BRACKET: "]",
  RIGHT_PAREN: ")",
  SEMICOLON: ";",
  SLASH: "/",
  STAR: "*",
};
const WORDS: Record<string, string> = {
  FLOATCONSTANT: "a number",
  IDENTIFIER: "a name",
  INTCONSTANT: "a whole number",
  UINTCONSTANT: "a whole number",
};
const ARGUMENTS = "no function with this name takes these arguments";
const PARAMETERS =
  "`mainImage` has two parameters: `void mainImage(out vec4 fragColor, in vec2 fragCoord)`.";
const TOO_EARLY = "The program ends too early: a `}`, a `)` or a `;` is missing.";
const VECTORS: Record<string, string> = { float: "vec", int: "ivec", uint: "uvec", bool: "bvec" };

/** The compiler's words, with types and signs as the reader writes them. */
export function plain(message: string): string {
  return message
    .replace(/'([^']*)'/g, (_, inner: string) => {
      const type = inner
        .replace(
          /\b(?:const|temp|global|smooth|flat|highp|mediump|lowp|uniform|in|out|inout) /g,
          "",
        )
        .replace(
          /(\d)-component vector of (float|int|uint|bool)/g,
          (_, n: string, of: string) => `${VECTORS[of]}${n}`,
        )
        .replace(
          /(\d)X(\d) matrix of float/g,
          (_, n: string, m: string) => `mat${n === m ? n : `${n}x${m}`}`,
        );
      return `'${type.trim()}'`;
    })
    .replace(/\b[A-Z]+(?:_[A-Z]+)?\b/g, (word) =>
      SIGNS[word] ? `'${SIGNS[word]}'` : (WORDS[word] ?? word),
    )
    .replace(/^'' : /, "")
    .replace(/ : {2,}/g, " : ")
    .replace(" (or there is no acceptable conversion)", "")
    .replace("no matching overloaded function found", ARGUMENTS)
    .replace(/^'constructor' : |^'assign' : /, "")
    .replace(/^'string literal' : .*/, "GLSL has no texts")
    .replace(/^'\uFFFD+' : unexpected token/, "GLSL does not have this character")
    .trim();
}

/** The mistake that everybody makes first: `1` where the language wants `1.0`. */
const POINT = ". A number for a float is written with a point: 1.0, not 1.";
const MIXED = [
  /cannot convert from 'int' to '(?:float|vec\d)'/,
  /no operation '[^']+' exists .*'int'.*'(?:float|vec\d|mat\d)'/,
  /no operation '[^']+' exists .*'(?:float|vec\d|mat\d)'.*'int'/,
];

/** What a beginner may need beside the compiler's words. */
function hint(message: string, about: string, below: string): string {
  if (MIXED.some((mixed) => mixed.test(message))) return POINT;
  if (/^iChannel\d$/.test(about)) return ". A shader has no textures here.";
  const defined =
    /^\w+$/.test(about) && new RegExp(`\\b${about}\\s*\\([^;{]*\\)\\s*\\{`).test(below);
  return defined && message.includes(ARGUMENTS) ? ". Define it above the place that uses it." : "";
}

/** The place of a message: the name or sign that it is about, nearest to its column or alone on its line; else the line. */
function placeOf(row: string, about: string, column: number | undefined): [number, number] {
  const word = /^\w+$/.test(about);
  const places: number[] = [];
  for (let at = row.indexOf(about); about !== "" && at >= 0; at = row.indexOf(about, at + 1))
    if (!word || (!/\w/.test(row[at - 1] ?? "") && !/\w/.test(row[at + about.length] ?? "")))
      places.push(at);
  const near = places.sort((a, b) => Math.abs(a - (column ?? 0)) - Math.abs(b - (column ?? 0)))[0];
  if (near !== undefined && (column !== undefined || places.length === 1))
    return [near, near + about.length];
  if (column !== undefined && /\S/.test(row[column] ?? "")) {
    let [from, to] = [column, column + 1];
    if (/\w/.test(row[column] ?? "")) {
      while (/\w/.test(row[from - 1] ?? "")) from--;
      while (/\w/.test(row[to] ?? "")) to++;
    }
    return [from, to];
  }
  const start = row.length - row.trimStart().length;
  return [start, Math.max(row.trimEnd().length, start)];
}

/** The diagnostics of a compiler's `log` on `shader`, made from `text`: one a line, as a second is mostly its echo. */
export function diagnosticsOf(log: string, { added, image }: Shader, text: string): Diagnostic[] {
  const rows = text.split("\n");
  const code = bare(text).split("\n");
  const lastOf = (some: string[]) => some.findLastIndex((row) => row.trim() !== "");
  const found = new Map<number, Diagnostic>();
  const add = (line: number, [from, to]: [number, number], severity: 1 | 2, message: string) => {
    if ((found.get(line)?.severity ?? 3) <= severity) return;
    const range = { start: { line, character: from }, end: { line, character: to } };
    found.set(line, { range, severity, message });
  };
  for (const said of log.split(/\r?\n|\0/)) {
    const [, kind, row, column, rest] =
      /^(ERROR|WARNING): [^:]*:(\d+)(?::(\d+))?: (.*)$/.exec(said) ?? [];
    if (!kind || !row || rest === undefined || rest.includes("compilation terminated")) continue;
    const severity = kind === "ERROR" ? 1 : 2;
    const line = Number(row) - 1 - added;
    if (line >= rows.length) {
      // What was added after the program does not fit it.
      if (found.size > 0) break;
      if (image !== undefined && !/syntax error|not allowed|function definition/i.test(rest))
        add(image, placeOf(rows[image] ?? "", "mainImage", undefined), severity, PARAMETERS);
      else {
        const last = Math.max(lastOf(code), 0);
        add(last, placeOf(rows[last] ?? "", "", undefined), severity, TOO_EARLY);
      }
      break;
    }
    const own = rows[line];
    if (own === undefined) continue;
    const about = /^'([^']*)' :/.exec(rest)?.[1] ?? "";
    const [from, to] = placeOf(own, about, column === undefined ? undefined : Number(column) - 1);
    // The compiler sees that a `;` is missing only at the next word, a line further down.
    const before = lastOf(code.slice(0, line));
    if (/^'' : +syntax error.*SEMICOLON/.test(rest) && before >= 0 && !own.slice(0, from).trim()) {
      const end = (code[before] ?? "").trimEnd().length;
      add(
        before,
        [Math.max(end - 1, 0), end],
        severity,
        "A ';' is missing at the end of this line.",
      );
      continue;
    }
    const message = plain(rest);
    add(
      line,
      [from, to],
      severity,
      message + hint(message, about, code.slice(line + 1).join("\n")),
    );
  }
  return [...found.values()].sort((a, b) => a.range.start.line - b.range.start.line);
}
