/** The names that a program declares itself, read without a compiler: its functions, constants, macros and variables. */
import { bare } from "./program.ts";

export interface Name {
  name: string;
  /** Its line, from 0. */
  line: number;
  /** How it is declared: `float circle(vec2 p, float r)`. */
  declared: string;
  /** The parameters of a function, or of a macro that takes some. */
  takes?: string[];
}

const TYPE = "(?:void|bool|float|u?int|[iub]?vec[234]|mat[234](?:x[234])?)";
const FUNCTION = new RegExp(
  `\\b((?:(?:high|medium|low)p\\s+)?(?:${TYPE}|[A-Z]\\w*)\\s+(\\w+)\\s*\\(([^(){};]*)\\))\\s*\\{`,
  "g",
);
const MACRO = /^[ \t]*#[ \t]*define[ \t]+(\w+)(?:\(([^)]*)\))?[^\n]*/gm;
const STRUCT = /\bstruct\s+(\w+)/g;
const VARIABLE = new RegExp(
  `\\b((?:const\\s+|uniform\\s+|in\\s+|out\\s+|inout\\s+)*(?:(?:high|medium|low)p\\s+)?(?:${TYPE}|[A-Z]\\w*))\\s+(\\w+)([^;{}]*)`,
  "g",
);

const split = (parameters: string) =>
  parameters
    .split(",")
    .map((one) => one.trim().replace(/\s+/g, " "))
    .filter((one) => one !== "" && one !== "void");

/** The names in their order. */
export function namesOf(text: string): Name[] {
  const code = bare(text);
  const line = (at: number) => code.slice(0, at).split("\n").length - 1;
  const names: Name[] = [];
  for (const { 1: name = "", 2: takes, index } of code.matchAll(MACRO))
    names.push({
      name,
      line: line(index),
      declared: `#define ${name}${takes === undefined ? "" : `(${takes})`}`,
      ...(takes !== undefined && { takes: split(takes) }),
    });
  for (const { 1: name = "", index } of code.matchAll(STRUCT))
    names.push({ name, line: line(index), declared: `struct ${name}` });
  for (const { 1: declared = "", 2: name = "", 3: takes = "", index } of code.matchAll(FUNCTION))
    names.push({
      name,
      line: line(index),
      declared: declared.replace(/\s+/g, " "),
      takes: split(takes),
    });
  for (const found of code.matchAll(VARIABLE)) {
    const [whole, type = "", first = "", rest = ""] = found;
    if (/^\s*\(/.test(rest)) continue;
    const kind = type.replace(/\s+/g, " ");
    const at = found.index + whole.length - rest.length - first.length;
    names.push({ name: first, line: line(at), declared: `${kind} ${first}` });
    // `float a = f(1, 2), b;`: the commas outside of brackets part the names. A parameter's comma ends it.
    let depth = 0;
    for (const more of rest.matchAll(/[([]|[)\]]|,\s*(\w+)\s*(?=[=,[]|$)/g)) {
      if (/[([]/.test(more[0][0] ?? "")) depth++;
      else if (/[)\]]/.test(more[0][0] ?? "")) depth--;
      if (depth < 0) break;
      if (depth === 0 && more[1])
        names.push({
          name: more[1],
          line: line(at + first.length + more.index + more[0].indexOf(more[1])),
          declared: `${kind} ${more[1]}`,
        });
    }
  }
  return names.sort((a, b) => a.line - b.line);
}

/** What a name stands for at a line: the last declaration above it, else the first one below. */
export const declarationOf = (names: Name[], name: string, line: number): Name | undefined =>
  names.findLast((one) => one.name === name && one.line <= line) ??
  names.find((one) => one.name === name);

/** The call that a place stands in: the function's name, and the number of the argument, from 0. */
export function callAt(
  text: string,
  offset: number,
): { name: string; argument: number } | undefined {
  const code = bare(text.slice(0, offset));
  let depth = 0;
  let argument = 0;
  for (let at = code.length - 1; at >= 0; at--) {
    const c = code[at];
    if (c === ")" || c === "]") depth++;
    else if (c === "(" || c === "[") {
      if (depth > 0) depth--;
      else {
        const name = /(\w+)\s*$/.exec(code.slice(0, at))?.[1];
        return c === "(" && name && !/^(?:if|for|while|switch|return)$/.test(name)
          ? { name, argument }
          : undefined;
      }
    } else if (c === "," && depth === 0) argument++;
    else if (c === ";" || c === "{" || c === "}") return undefined;
  }
  return undefined;
}
