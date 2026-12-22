/** Asks ECL, with words.lisp, for the names that its packages export, or those of libraries. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Files } from "./ecl.ts";
import { startNode } from "./node.ts";
import type { Word } from "./words.ts";

/** How words.lisp prints a name. */
type Line = [string, string, string, string | null, string | null];

export async function askWords(
  dir: string,
  driver: string,
  libraries: string[] = [],
  more: Files["more"] = {},
): Promise<Word[]> {
  let printed = "";
  const ecl = await startNode(
    dir,
    driver,
    {
      print: (stream, text) => {
        if (stream === "stdout") printed += text;
        else if (libraries.length === 0) throw new Error(text);
      },
      told: (what, text) => {
        if (what === "message") throw new Error(text);
      },
    },
    more,
  );
  const text = readFileSync(join(import.meta.dirname, "words.lisp"), "utf8");
  const names = libraries.map((name) => `"${name}"`).join(" ");
  const ending = await ecl.call(
    "run",
    `(:parts (("words" "${text.replace(/[\\"]/g, "\\$&")}" nil)) :arguments (${names}))`,
  );
  if (ending) throw new Error(JSON.stringify(ending));
  return printed
    .split("\n")
    .filter((line) => line.startsWith('["'))
    .map((line) => {
      const [name, of, kind, parameters, documentation] = JSON.parse(line) as Line;
      return {
        name,
        package: of,
        kind,
        parameters:
          parameters
            ?.replace(/ &aux .*(?=\))/, "")
            .replace(/&(?:whole|environment) [^\s)]+ ?/g, "")
            .replace(/ \)$/, ")") ?? null,
        documentation:
          documentation
            // `Function in COMMON-LISP package:', and `Args: (x)' where the parameters are known.
            ?.replace(/^\w[\w ]* in [\w-]+ package:\n+/, "")
            .replace(parameters ? /^Args: \(.*\)\n/ : /^$/, "")
            .trim() ?? null,
      };
    });
}
