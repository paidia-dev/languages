/** The order in which files of Fortran modules are compiled: each after those it uses. */
export interface File {
  name: string;
  text: string;
}

const MODULE = /^[ \t]*module[ \t]+(?!procedure\b|function\b|subroutine\b)(\w+)[ \t]*(?:!.*)?$/gim;
const USE = /^[ \t]*use\b(?:[ \t]*,[ \t]*\w+)?[ \t]*(?:::)?[ \t]*(\w+)/gim;
const SUBMODULE = /^[ \t]*submodule[ \t]*\([ \t]*(\w+)/gim;

const names = (pattern: RegExp, { text }: File) =>
  [...text.matchAll(pattern)].map((m) => (m[1] ?? "").toLowerCase());

/** The modules in a file. */
export const modulesIn = (file: File) => names(MODULE, file);

export function inOrder<T extends File>(files: T[]): T[] {
  const home = new Map(files.flatMap((file) => modulesIn(file).map((name) => [name, file])));
  const done = new Set<T>();
  const visit = (file: T, from: T[]) => {
    if (done.has(file)) return;
    if (from.includes(file))
      throw new Error(`modules that use each other: ${from.map((f) => f.name).join(", ")}`);
    for (const name of [...names(USE, file), ...names(SUBMODULE, file)]) {
      const used = home.get(name);
      if (used && used !== file) visit(used, [...from, file]);
    }
    done.add(file);
  };
  for (const file of files) visit(file, []);
  return [...done];
}
