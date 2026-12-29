/**
 * Harper, the checker (modules/languages/_english/harper.nix): what it finds in a text, with the places as
 * offsets and each suggestion as the words to put there.
 */
interface Suggestion {
  /** 0 puts the text in the place of what was found, 1 takes that away, 2 puts it after. */
  kind(): number;
  get_replacement_text(): string;
}
interface Lint {
  span(): { start: number; end: number };
  lint_kind_pretty(): string;
  message(): string;
  suggestions(): Suggestion[];
}
interface Linter {
  organized_lints(
    text: string,
    language: number,
    allHeadings: boolean,
    regexMask: string | undefined,
    dedup: boolean,
    isolateEnglish: boolean,
  ): { group: string; lints: Lint[] }[];
  get_lint_descriptions_as_json(): string;
}
/** wasm-bindgen's glue, which build.ts puts before the worker. */
declare const wasm_bindgen: ((init: { module_or_path: unknown }) => Promise<unknown>) & {
  /** With quotes a method of that name, which wasm-bindgen writes, and no constructor. */
  Linter: { "new"(dialect: number): Linter };
};

const MARKDOWN = 1;
/** The values of the option, in Harper's order. */
export const DIALECTS = ["american", "british", "australian", "canadian", "indian"];

/** Kinds that are no mistakes, but a matter of taste. */
const STYLE = ["Enhancement", "Readability", "Redundancy", "Style"];

export interface Finding {
  start: number;
  end: number;
  /** What stands there. */
  text: string;
  /** The name of Harper's rule, and what the rule is for. */
  rule: string;
  about: string;
  kind: string;
  style: boolean;
  message: string;
  /** What to write there instead, the best first. An empty text takes it away. */
  instead: string[];
}

export type Check = (text: string, dialect?: string) => Finding[];

export async function load(): Promise<Check> {
  await wasm_bindgen({ module_or_path: fetch("harper_wasm_bg.wasm") });
  const linters = new Map<string, Linter>();
  const known = new Map<string, Finding[]>();
  let about: Record<string, string> | undefined;
  return (text, dialect = DIALECTS[0] as string) => {
    // The editor and each output ask for the same text.
    const key = `${dialect} ${text}`;
    const before = known.get(key);
    if (before) return before;
    const linter =
      linters.get(dialect) ?? wasm_bindgen.Linter.new(Math.max(DIALECTS.indexOf(dialect), 0));
    linters.set(dialect, linter);
    about ??= JSON.parse(linter.get_lint_descriptions_as_json()) as Record<string, string>;
    const rules = about;
    const found = linter
      .organized_lints(text, MARKDOWN, false, undefined, true, false)
      .flatMap(({ group, lints }) =>
        lints.map((lint): Finding => {
          const { start, end } = lint.span();
          const there = text.slice(start, end);
          const kind = lint.lint_kind_pretty();
          const instead = lint.suggestions().map((suggestion) => {
            const words = suggestion.get_replacement_text();
            return suggestion.kind() === 2 ? there + words : words;
          });
          return {
            ...{ start, end, text: there, rule: group, about: rules[group] ?? "", kind },
            ...{ style: STYLE.includes(kind) },
            // Harper asks "Did you mean to spell …?" for each unknown word, a name too. Its other messages are
            // in Markdown, which a diagnostic and a table do not read.
            message:
              group === "SpellCheck"
                ? `“${there}” is not in the dictionary.`
                : lint.message().replace(/`([^`]+)`/g, "“$1”"),
            instead: [...new Set(instead)],
          };
        }),
      )
      .sort((a, b) => a.start - b.start || a.end - b.end);
    if (known.size >= 8) known.clear();
    known.set(key, found);
    return found;
  };
}

/** A text with the first suggestion for each finding taken, and where each of them stands in it. */
export function corrected(text: string, found: Finding[]) {
  const changes: { from: [number, number]; to: [number, number]; words: string }[] = [];
  let done = "";
  let at = 0;
  for (const { start, end, instead } of found) {
    const [words] = instead;
    if (words === undefined || start < at) continue;
    done += text.slice(at, start);
    changes.push({ from: [done.length, done.length + words.length], to: [start, end], words });
    done += words;
    at = end;
  }
  return { text: done + text.slice(at), changes };
}
