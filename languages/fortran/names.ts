/**
 * Writes the names that Fortran itself has, for completion and hover, from Flang's source: its tables
 * of intrinsic procedures with their arguments, and the words its parser reads. Run by
 * modules/languages/fortran.nix:
 *
 *   node languages/fortran/names.ts <Flang's source> <names.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** `names.json`. */
export interface Names {
  /** The arguments of each way to call it, those that may be left out in brackets. */
  intrinsics: Record<string, string[]>;
  keywords: string[];
}

type Value = string | Value[];
/** A table in C++, `Type name[]{ … };`, as lists of its words and texts. */
export function table(source: string, name: string): Value[] {
  const [, text] = source.split(`${name}[]{`);
  if (text === undefined) throw new Error(`no table ${name}`);
  const json = text
    .slice(0, text.indexOf("\n};"))
    .replace(/\/\/.*/g, "")
    .replace(/[\w:]+(?=\{)/g, "")
    .replace(/"[^"]*"|[{}]|[\w:]+(?: \| [\w:]+)*|,(?=\s*})/g, (part) =>
      part === "{" ? "[" : part === "}" ? "]" : part === "," ? "" : `"${part.replaceAll('"', "")}"`,
    );
  return JSON.parse(`[${json.trim().replace(/,$/, "")}]`) as Value[];
}

/** Arguments that many procedures have, by the names Flang's tables give them. */
const SHARED = /^(Optional|Required|Defaulting|MatchingDefault|SizeDefault)(DIM|KIND|MASK|TEAM)$/;

/** `array [, dim] [, mask]`, from an entry's list of arguments. */
export function signature(entry: Value): string {
  let shown = "";
  for (const argument of entry[1] as Value[]) {
    const [, how, shared] = SHARED.exec(String(argument)) ?? [];
    const name = shared?.toLowerCase() ?? argument[0];
    if (argument === "MissingDIM" || argument.includes("Optionality::missing")) continue;
    const next = `${shown === "" ? "" : ", "}${name}`;
    if (argument.includes("Optionality::repeats")) shown += " [, ...]";
    else if (argument.includes("Optionality::optional") || (how && how !== "Required"))
      shown += `${shown === "" ? "" : " "}[${next}]`;
    else shown += next;
  }
  return shown;
}

if (import.meta.main) {
  const [flang, out] = process.argv.slice(2);
  if (!flang || !out) throw new Error("usage: names.ts <source> <names.json>");
  const read = (path: string) => readFileSync(join(flang, "lib", path), "utf8");
  const tables = read("Evaluate/intrinsics.cpp");
  const intrinsics: Names["intrinsics"] = {};
  for (const name of ["genericIntrinsicFunction", "intrinsicSubroutine"])
    for (const entry of table(tables, name)) {
      const [called] = entry as [string];
      // Flang's own begin with "__".
      if (!/^[a-z]/.test(called)) continue;
      const ways = intrinsics[called] ?? [];
      intrinsics[called] = [...new Set([...ways, signature(entry)])];
    }
  // The statements of Fortran, without those of OpenMP, OpenACC and CUDA.
  const words = ["Fortran", "executable", "io", "program"].flatMap((name) =>
    [
      ...read(`Parser/${name}-parsers.cpp`).matchAll(/"([A-Z][A-Z ]+)\(?"(?:_s?p?tok|_id)?/g),
    ].flatMap(([, words = ""]) => words.toLowerCase().trim().split(/ +/)),
  );
  const keywords = [...new Set(words)].filter((word) => word.length > 1).sort();
  if (Object.keys(intrinsics).length < 150 || keywords.length < 80)
    throw new Error("names missing");
  writeFileSync(out, JSON.stringify({ intrinsics, keywords } satisfies Names));
}
