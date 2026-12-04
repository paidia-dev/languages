/**
 * The languages of the built playgrounds directory (PLAYGROUNDS_DIR), for
 * the pages: each package's manifest, its examples' code, and their static
 * HTML, highlighted by the package's own grammar at build time.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { escapeHtml, type Grammar, Highlighter } from "code-playgrounds/highlight";

const dir = process.env["PLAYGROUNDS_DIR"] ?? "";

export interface Example {
  name: string;
  code: string;
  html: string;
  error: boolean;
}

export interface LanguageInfo {
  id: string;
  name: string;
  description: string;
  aliases: string[];
  examples: Example[];
}

interface Manifest {
  name: string;
  description?: string;
  aliases: string[];
  grammar: { path: string };
  examples: { name: string; path: string; status?: string }[];
}

const json = <T>(path: string) => JSON.parse(readFileSync(path, "utf8")) as T;

let cached: LanguageInfo[] | undefined;

/** The languages, read once per build, highlighted by one highlighter for all grammars. */
export function languages(): LanguageInfo[] {
  if (cached) return cached;
  const index = json<{ packages: { id: string; path: string }[] }>(join(dir, "index.json"));
  const packages = index.packages.map((p) => {
    const base = join(dir, p.path);
    const manifest = json<Manifest>(join(base, "manifest.json"));
    return {
      id: p.id,
      base,
      manifest,
      grammar: json<Grammar>(join(base, manifest.grammar.path)),
    };
  });
  const highlighter = new Highlighter(packages.map((p) => p.grammar));
  cached = packages
    .map(({ id, base, manifest, grammar }) => ({
      id,
      name: manifest.name,
      description: manifest.description ?? "",
      aliases: manifest.aliases,
      examples: manifest.examples.map((e) => {
        const code = readFileSync(join(base, e.path), "utf8").replace(/\n$/, "");
        return {
          name: e.name,
          code,
          html: highlighter.toHtml(grammar.name, code) || escapeHtml(code),
          error: e.status === "error",
        };
      }),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return cached;
}
