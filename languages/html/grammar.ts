/**
 * Writes the HTML or the CSS TextMate grammar from Shiki's `@shikijs/langs` (MIT; the grammars are
 * those of VS Code's own extensions, MIT, from TextMate's bundles), with Shiki's licence, run in the
 * repository's node_modules by modules/languages/html.nix:
 *
 *   node languages/html/grammar.ts <out-dir> html|css
 *
 * Writes `<id>.tmLanguage.json` and `LICENSE.grammar`.
 *
 * A package holds one grammar, and Shiki's HTML leaves CSS and JavaScript to theirs. CSS's rules go
 * into HTML's file under names of their own. JavaScript's would make it five times as large for a
 * language that does not run here, so a script has the colour of plain text.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

interface Rule {
  include?: string;
  [key: string]: unknown;
}
interface Grammar extends Rule {
  scopeName: string;
  patterns: Rule[];
  repository: Record<string, Rule>;
}

const [out, id] = process.argv.slice(2);
if (!out || (id !== "html" && id !== "css"))
  throw new Error("usage: grammar.ts <out-dir> html|css");
mkdirSync(out, { recursive: true });

async function grammarOf(scope: string, module: string): Promise<Grammar> {
  const { default: all } = (await import(module)) as { default: Grammar[] };
  const grammar = all.find(({ scopeName }) => scopeName === scope);
  if (!grammar) throw new Error(`${module}: no grammar ${scope}`);
  return grammar;
}

/** The rule with each reference as `name` gives it; one that it gives nothing for goes. */
function renamed<T>(value: T, name: (include: string) => string | undefined): T {
  if (Array.isArray(value))
    return value.flatMap((v: Rule) => {
      if (typeof v?.include !== "string") return [renamed(v, name)];
      const include = name(v.include);
      return include ? [{ ...v, include }] : [];
    }) as T;
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, renamed(v, name)])) as T;
}

const css = await grammarOf("source.css", "@shikijs/langs/css");

async function html(): Promise<Grammar> {
  // Its injection marks a lone `<`, which the language server does with a message.
  const {
    injections: _,
    embeddedLangs: _langs,
    ...page
  } = await grammarOf("text.html.basic", "@shikijs/langs/html");
  const { patterns, repository, ...rest } = renamed(page as Grammar, (include) =>
    include === "source.css"
      ? "#css"
      : include === page.scopeName
        ? "$self"
        : include.startsWith("source.")
          ? undefined
          : include,
  );
  const inside = (include: string) =>
    include.startsWith("#") ? `#css-${include.slice(1)}` : "#css";
  return {
    ...rest,
    scopeName: page.scopeName,
    patterns,
    repository: {
      ...repository,
      css: { patterns: renamed(css.patterns, inside) },
      ...Object.fromEntries(
        Object.entries(css.repository).map(([k, v]) => [`css-${k}`, renamed(v, inside)]),
      ),
    },
  };
}

const grammar = id === "css" ? css : await html();
writeFileSync(join(out, `${id}.tmLanguage.json`), `${JSON.stringify(grammar)}\n`);
// Not copied: the store's file is read-only, and the second grammar writes it again.
writeFileSync(
  join(out, "LICENSE.grammar"),
  readFileSync(join(import.meta.dirname, "../../node_modules/@shikijs/langs/LICENSE")),
);
