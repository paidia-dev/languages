/**
 * The languages of the built playgrounds directory (PLAYGROUNDS_DIR), for
 * the pages: each package's manifest, its examples' code, and their static
 * HTML, highlighted by the package's own grammar at build time.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { escapeHtml, type Grammar, Highlighter } from "@paidia/core/highlight";

const dir = process.env["PLAYGROUNDS_DIR"] ?? "";

export interface Example {
  name: string;
  code: string;
  html: string;
  error: boolean;
  /**
   * The playground's `inputs`: every field if the example's program reads an input or arguments, which its
   * manifest entry names; else the choices, if an output of the language has some.
   */
  inputs?: string;
  /** The files beside the code, as the package's own files hold them. */
  files: { path: string; text: string }[];
  /** What its input fields start with: the text of its `stdin`, and its `argv` as a command line. */
  stdin?: string;
  argv?: string;
}

export interface LanguageInfo {
  id: string;
  name: string;
  description: string;
  aliases: string[];
  examples: Example[];
  /** What an output of the package takes, in words: "standard input and arguments", or nothing. */
  takes: string;
  /** Whether an output has options or parameters, which the reader sets below the code. */
  chooses: boolean;
  /** Whether a script of the package draws some of its output, which this site does not let run. */
  draws: boolean;
  /** The page's toolbar: Run, Stop, Reset, the steps of a proof and the requests the server answers. */
  toolbar: string;
}

interface Manifest {
  name: string;
  description?: string;
  aliases: string[];
  grammar: { path: string };
  examples: {
    name: string;
    path: string;
    status?: string;
    files?: { path: string; source: string }[];
    /** The built package adds the file's hash to its path. */
    stdin?: string | { path: string };
    argv?: string[];
  }[];
  outputs: { takes?: string[]; options?: unknown[]; params?: unknown[] }[];
  workers: { variants: { features?: string[] }[] }[];
  renderers?: unknown[];
}

const json = <T>(path: string) => JSON.parse(readFileSync(path, "utf8")) as T;

/** Arguments as the command line that an `argv` attribute holds: a word that needs quotes gets them. */
const commandLine = (argv: string[]) =>
  argv
    .map((word) => (/^[^\s'"\\]+$/.test(word) ? word : `"${word.replace(/["\\]/g, "\\$&")}"`))
    .join(" ");

/**
 * The toolbar names of the requests a language's server answers beyond hover and
 * completion (`format`, `rename`, `code-actions`), as its `initialize` answer says. A
 * control is drawn for a name before the server has started, so only these are named.
 */
const SERVER_REQUESTS: Record<string, string> = {
  beancount: "format",
  c: "format rename code-actions",
  catala: "rename",
  cedar: "format code-actions",
  chess: "code-actions",
  cpp: "format rename code-actions",
  css: "format rename code-actions",
  d2: "format",
  elixir: "format",
  dbml: "code-actions",
  dot: "rename code-actions",
  english: "code-actions",
  fsharp: "rename code-actions",
  gleam: "format rename code-actions",
  go: "format rename code-actions",
  html: "format rename code-actions",
  dart: "format rename code-actions",
  idris2: "code-actions",
  javascript: "format rename code-actions",
  koka: "code-actions",
  "llvm-ir": "code-actions",
  messageformat: "format",
  nix: "format rename code-actions",
  openqasm: "format rename",
  qsharp: "format rename code-actions",
  python: "format rename code-actions",
  "python-manim": "format rename code-actions",
  rocq: "code-actions",
  rust: "rename",
  rzk: "format",
  shell: "code-actions",
  sparql: "format rename code-actions",
  bqn: "format",
  csharp: "format rename code-actions",
  smiles: "code-actions",
  typescript: "format rename code-actions",
  uiua: "format",
  zig: "format rename code-actions",
};

interface Built {
  languages: LanguageInfo[];
  /** Code of the language with this id as static HTML. */
  highlight: (id: string, code: string) => string;
}

let cached: Built | undefined;

/** The languages by their names. */
export const languages = (): LanguageInfo[] => built().languages;

/** `code` as static HTML, highlighted by the grammar of the language with this id. */
export const highlight = (id: string, code: string): string => built().highlight(id, code);

/** The built directory, read once per build, with one highlighter for all grammars. */
function built(): Built {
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
  const highlight = (id: string, code: string) => {
    const grammar = packages.find((p) => p.id === id)?.grammar;
    return (grammar && highlighter.toHtml(grammar.name, code)) || escapeHtml(code);
  };
  const languages = packages
    .map(({ id, base, manifest }) => {
      const taken = new Set(manifest.outputs.flatMap((o) => o.takes ?? []));
      const takes = [
        ...(taken.has("stdin") ? ["standard input"] : []),
        ...(taken.has("argv") ? ["arguments"] : []),
      ].join(" and ");
      const chooses = manifest.outputs.some((o) => o.options?.length || o.params?.length);
      const steps = manifest.workers.some((w) =>
        w.variants.some((v) => v.features?.includes("steps")),
      );
      return {
        id,
        name: manifest.name,
        description: manifest.description ?? "",
        aliases: manifest.aliases,
        takes,
        chooses,
        draws: (manifest.renderers ?? []).length > 0,
        toolbar: ["run stop reset", steps && "step-back step step-to", SERVER_REQUESTS[id]]
          .filter(Boolean)
          .join(" "),
        examples: manifest.examples.map((e) => {
          const code = readFileSync(join(base, e.path), "utf8").replace(/\n$/, "");
          const stdin = typeof e.stdin === "object" ? e.stdin.path : e.stdin;
          const reads = stdin !== undefined || e.argv !== undefined;
          return {
            name: e.name,
            code,
            html: highlight(id, code),
            error: e.status === "error",
            files: (e.files ?? []).map(({ path, source }) => ({
              path,
              text: readFileSync(join(base, source), "utf8"),
            })),
            ...(reads ? { inputs: "" } : chooses ? { inputs: "options" } : {}),
            ...(stdin === undefined ? {} : { stdin: readFileSync(join(base, stdin), "utf8") }),
            ...(e.argv === undefined ? {} : { argv: commandLine(e.argv) }),
          };
        }),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  cached = { languages, highlight };
  return cached;
}
