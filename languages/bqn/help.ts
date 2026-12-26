/**
 * Reads what BQN's own project writes about the language (mlochbaum/BQN and dzaima/CBQN, checked
 * out) into the data the editor shows: the help page of each glyph, the key that types it, and
 * one line for each system value. reference.ts runs it at build time.
 */

export interface Glyph {
  /** Its names, such as `Prefixes` and `Take`. */
  names: string[];
  /** Its help page, as Markdown. */
  help: string;
}

export interface Reference {
  /** What `\` and a key give: `r` gives `↑`. */
  keys: Record<string, string>;
  glyphs: Record<string, Glyph>;
  /** `•Show`: what it does. */
  system: Record<string, string>;
}

const SITE = "https://mlochbaum.github.io/BQN";

/** A help page (`help/*.md`): the glyphs it is about, their names, and its text. */
export function helpPage(page: string): { glyphs: string[]; glyph: Glyph } {
  const lines = page.split("\n").filter((l) => !l.startsWith("*View this file"));
  const title = lines.find((l) => l.startsWith("# ")) ?? "";
  const glyphs = [...title.matchAll(/\(`+ ?(.+?) ?`+\)/gu)].map((m) => m[1] ?? "");
  const names = lines.flatMap((l) => /^## .*`: (.+)$/u.exec(l)?.[1] ?? []);
  const text: string[] = [];
  let code: string[] = [];
  const finish = () => {
    if (code.length > 0) text.push("```bqn", ...code, "```", "");
    code = [];
  };
  for (const line of lines) {
    if (line.startsWith("        ")) code.push(line.slice(8));
    else if (line.trim() !== "" || code.length === 0) {
      finish();
      if (line.startsWith("# ")) continue;
      text.push(
        line
          .replace(/^## (.+)$/u, "**$1**\n")
          .replaceAll("[→", "[")
          // To another page of the help, or to one beside its folder.
          .replace(
            /\]\((\.\.\/|(?!https?:))([^)#]+)\.md(#[^)]*)?\)/gu,
            (_, up, path, place = "") => `](${SITE}/${up ? "" : "help/"}${path}.html${place})`,
          ),
      );
    }
  }
  finish();
  return {
    glyphs,
    glyph: {
      names,
      help: text
        .join("\n")
        .replaceAll(/\n{3,}/g, "\n\n")
        .trim(),
    },
  };
}

/** `𝕎` is `𝕨` as a function, and has its page: each such letter with its other case. */
const CASES = ["𝕨𝕎", "𝕩𝕏", "𝕤𝕊", "𝕗𝔽", "𝕘𝔾"].map((pair) => [...pair] as [string, string]);

/** The pages of the special names' other case, as the project writes one for the two. */
export function withCases(glyphs: Record<string, Glyph>): Record<string, Glyph> {
  const all = { ...glyphs };
  for (const [lower, upper] of CASES) {
    const page = all[lower] ?? all[upper];
    if (page) all[lower] = all[upper] = page;
  }
  return all;
}

/**
 * The key map of the project's Readline file (`editors/inputrc`), but the keys for a character
 * that is not one of `glyphs`: it has some of APL's.
 */
export function keyMap(inputrc: string, glyphs: Record<string, unknown>): Record<string, string> {
  const pairs = [...inputrc.matchAll(/^"\\\\(\\?.)" "(.+)"$/gmu)].map(
    (m) => [(m[1] ?? "").at(-1) ?? "", m[2] ?? ""] as const,
  );
  return Object.fromEntries(pairs.filter(([key, glyph]) => key !== glyph && glyph in glyphs));
}

/**
 * The system values CBQN has (its `docs/system.md`: a table, then a section for each of its own),
 * but `absent`. Each has its line in a table of BQN's specification (`spec/system.md`), or the
 * first sentence that names it there or in CBQN's section.
 */
export function systemValues(cbqn: string, spec: string, absent: string[]): Record<string, string> {
  const rows = (text: string) =>
    [...text.matchAll(/^\| `(•[^`.]+)` *\| *(.*?) *\|?$/gmu)].map(
      (m) => [m[1] ?? "", m[2] ?? ""] as const,
    );
  const described = new Map(rows(spec));
  const sections = [...cbqn.matchAll(/^## `(•[^`.]+)`\n\n([^\n]+)/gmu)].map(
    (m) => [m[1] ?? "", m[2] ?? ""] as const,
  );
  const sentences = spec
    .split("\n")
    .filter((l) => /^[A-Z`]/.test(l))
    .flatMap((l) => l.split(/(?<=\.) (?=[A-Z`])/));
  const names = [...rows(cbqn), ...sections].map(([name]) => name);
  const own = new Map(sections.map(([name, text]) => [name, text.split(/(?<=\.) /)[0] ?? ""]));
  return Object.fromEntries(
    names
      .filter((name) => !absent.includes(name))
      .map((name) => [
        name,
        described.get(name) ??
          sentences.find((sentence) => sentence.includes(`\`${name}\``)) ??
          own.get(name) ??
          "",
      ]),
  );
}
