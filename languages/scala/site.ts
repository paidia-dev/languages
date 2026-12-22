/**
 * The site's own libraries (docs/plan.md L62) as the workers of the Scala package read them. A
 * published one is two files (./jar.ts); the site's own code is its text, which is compiled with
 * each program: the compiler of a page writes no TASTy, which another compile would need.
 */
import type { Diagnostic } from "@paidia/worker";
import { available, type Library, listLibraries, readLibraries } from "../libraries.ts";
import type { SourceFile } from "./compiler.ts";

export interface Site {
  libraries: Library[];
  /** What programs compile against, and the code they are linked with, by path. */
  types: string[];
  code: string[];
  /** The site's own code. */
  own: SourceFile[];
}

export async function loadSite(): Promise<Site> {
  const libraries = await listLibraries();
  const ending = (end: string) =>
    libraries.flatMap((library) => library.files).filter((path) => path.endsWith(end));
  const sources = libraries.filter((library) =>
    library.files.some((path) => path.endsWith(".json")),
  );
  return {
    libraries,
    types: ending(".jar"),
    code: ending("-ir.zip"),
    own: (await readLibraries<SourceFile[]>(sources)).flat(),
  };
}

/** What the compiler says of a name that is not there. */
const MISSING = /^Not found: |is not a member of /;

/** The compiler's message for a macro that it would have to link first. */
const MACRO = /Scala\.js macro entry points? (?:is|are) not linked: ([\w.$]+)/;

const ORIGIN = { line: 0, character: 0 };

/**
 * The compiler's diagnostics with what this playground knows of them: what there is where an import
 * finds nothing, and that a library's macros do not run. The compiler places a macro by where it is
 * in its own file, which is no place in the program, and then says what else is wrong in that file.
 */
export function explain(
  diagnostics: readonly Diagnostic[],
  text: string,
  libraries: readonly Library[],
): Diagnostic[] {
  const lines = text.split("\n");
  const macros = diagnostics.flatMap((d) => MACRO.exec(d.message)?.[1] ?? []);
  const names = [...new Set(macros.map((name) => name.replace(/\$(?:package\$)?$/, "")))];
  const rest = diagnostics.filter(
    ({ message, range }) =>
      !MACRO.test(message) &&
      (macros.length === 0 || range.end.line > 0 || range.end.character > 0),
  );
  const there = available(libraries);
  return [
    ...names.map((name) => ({
      range: { start: ORIGIN, end: ORIGIN },
      severity: 1 as const,
      source: "scala",
      message: `The program uses ${name}, a macro of a library, and those do not run in this playground.`,
    })),
    ...rest.map((d) =>
      there !== "" &&
      /^\s*import\b/.test(lines[d.range.start.line] ?? "") &&
      MISSING.test(d.message)
        ? { ...d, message: `${d.message}\n\nThis playground has ${there}, besides Scala's own.` }
        : d,
    ),
  ];
}
