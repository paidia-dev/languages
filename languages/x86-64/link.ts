/**
 * What LLVM's linking library (link.cpp) says of a program, for both assemblers.
 */
import type { Range } from "@paidia/protocol";
import type { Label, Program, Section, Syntax } from "./program.ts";

/** What link.cpp says of a program. */
export interface Linked {
  sections?: Section[];
  labels?: Label[];
}

/** The section of the instructions before `main` (link.cpp), which are not the reader's. */
export const STARTUP = ".startup";

/** The program of what was linked. */
export function programOf(
  { sections = [], labels = [] }: Linked,
  file: Uint8Array<ArrayBuffer>,
  code: Map<number, Range>,
): Program {
  const own = sections.filter((s) => s.size > 0).sort((a, b) => a.start - b.start);
  const startup = own.find((s) => s.name === STARTUP);
  return {
    file,
    sections: own,
    labels: labels
      // LLVM's names for places of its own.
      .filter(([name, address]) => address !== startup?.start && !/^\.Ltmp\d+$/.test(name))
      .sort((a, b) => a[1] - b[1]),
    whole: labels.some(([name]) => name === "_start"),
    code,
  };
}

/**
 * What to say of a start that `ld` would not find, as it is no name for other
 * files; or undefined. `make` is the directive that makes it one.
 */
export function hiddenStart(
  labels: Label[],
  make: string,
): [name: string, message: string] | undefined {
  const start = labels.find(([name]) => name === "_start");
  const name = start ? "_start" : "main";
  const hidden = labels.find((label) => label[0] === name && !label[2]);
  return (
    hidden && [
      name,
      `Outside this page the linker does not find \`${name}\` without \`${make} ${name}\``,
    ]
  );
}

/** What to say of a program that does not link. */
export function linkFailure(failure: string, syntax: Syntax): string {
  const missing = /^undefined symbol '(.*)'$/.exec(failure)?.[1];
  if (missing !== undefined)
    return `Nothing here is called \`${missing}\`: the program is this one text, without the C library`;
  const section = /^section '(.*)' is not in the memory$/.exec(failure)?.[1];
  if (section !== undefined)
    return `The section \`${section}\` is not in the program's memory: write ${syntax === "nasm" ? `\`section ${section} alloc\`` : `\`.section ${section}, "a"\``}, and \`${syntax === "nasm" ? "write" : "w"}\` too if the program writes there`;
  const twice = /^two sections of code are called '(.*)'$/.exec(failure)?.[1];
  if (twice !== undefined) return `Two sections of code are called \`${twice}\``;
  if (failure === "the program is too large")
    return "The program is too large: 16 MiB of code and data, and 64 MiB with its zeros, are the most";
  if (/is out of range of/.test(failure))
    return "This address does not fit in the bytes that are for it";
  if (/^unsupported relocation/.test(failure))
    return `This kind of address does not link here (${failure.replace(/^unsupported relocation /, "")})`;
  return `The program does not link: ${failure}`;
}
