/**
 * The language worker of the Fortran package. Flang itself answers: its messages about the text,
 * its table of the names a program declares, and where each is declared (./scope.ts). Fortran's own
 * procedures and keywords are those of Flang's source (./names.ts).
 *
 * The run worker is a separate one (./run.ts), so that a program that never ends restarts the
 * runner and not the editor. Flang runs to its end and nothing interrupts it, so a change waits for
 * the next one before a check.
 */
import type { Position } from "@paidia/protocol";
import { type CompletionItem, type Document, serve } from "@paidia/worker";
import type { Source } from "../cc/source.ts";
import { type Library, listLibraries } from "../libraries.ts";
import { loadCompiler } from "./compiler.ts";
import { diagnostics, said } from "./messages.ts";
import type { Names } from "./names.ts";
import { codeOf, type Kind, pathAt, type Place, Scopes } from "./scope.ts";
import { sourceOf } from "./source.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

const DEBOUNCE_MS = 250;

/** LSP's kinds of completion items. */
const KIND: Record<Kind | "intrinsic" | "keyword", number> = {
  procedure: 3,
  interface: 3,
  type: 22,
  variable: 6,
  intrinsic: 3,
  keyword: 14,
};

const fence = (code: string) => `\`\`\`fortran\n${code}\n\`\`\``;

/** The end of the word at a position of a line, outside of a comment or a text. */
function wordEnd(line: string, character: number): number | undefined {
  const word = [...codeOf(line).matchAll(/[a-z]\w*/gi)].find(
    (m) => m.index <= character && character <= m.index + m[0].length,
  );
  return word && word.index + word[0].length;
}

/** `grid: main.f90, 4, 24-28`: a name and where it is declared. */
const PLACE = /^([a-z]\w*): \/?(.+), (\d+), (\d+)-(\d+)$/gm;

async function start() {
  const [libraries, names] = await Promise.all([
    listLibraries(),
    fetch("names.json").then((r) => r.json() as Promise<Names>),
  ]);
  const compiler = await loadCompiler(libraries.flatMap((l: Library) => l.files));
  const documents = new Map<string, Document>();
  /** The names of the last text of each document that Flang could read: none, where it could none. */
  const read = new Map<string, Scopes | undefined>();
  /** The last text that was asked where its names are declared. */
  let places: { text: string; places: Place[] } | undefined;

  const placesOf = async (source: Source): Promise<Place[]> => {
    if (places?.text === source.text) return places.places;
    const { stdout } = await compiler.exclusive(() =>
      compiler.flang(source, ["-fget-symbols-sources"]),
    );
    const found = [...stdout.matchAll(PLACE)].flatMap(([, name = "", file, line, from, to]) => {
      const start = source.position(file as string, Number(line), Number(from));
      const end = source.position(file as string, Number(line), Number(to));
      return start && end ? [{ name, range: { start, end } }] : [];
    });
    places = { text: source.text, places: found };
    return found;
  };

  /** Reads a text for its messages and its names, which Flang has too where it finds an error in it. */
  const check = async (uri: string, text: string) => {
    const source = sourceOf(text);
    const ran = await compiler.flang(source, ["-fdebug-dump-all"]);
    const names = ran.stdout.includes("symbols dump");
    read.set(uri, names ? new Scopes(ran.stdout, text) : read.get(uri));
    return { source, found: said(ran, source) };
  };
  /** The names of a document, also before its first check. */
  const scopesOf = (uri: string, text: string) =>
    read.has(uri)
      ? read.get(uri)
      : compiler.exclusive(async () => {
          if (!read.has(uri)) await check(uri, text);
          return read.get(uri);
        });

  /** The names that lead to a position, `list%head`, with the scopes of its document. */
  const at = async (uri: string, text: string, { line, character }: Position) => {
    const source = sourceOf(text);
    const end = wordEnd(source.line(line), character);
    const path = end === undefined ? [] : pathAt(source.line(line), end);
    return { source, path, line, scopes: await scopesOf(uri, text) };
  };
  /** The same for a request with a position. */
  const asked = async (params: unknown) => {
    const { textDocument, position } = params as {
      textDocument: { uri: string };
      position: Position;
    };
    const { uri } = textDocument;
    return { uri, ...(await at(uri, documents.get(uri)?.text ?? "", position)) };
  };

  serve({
    name: "fortran",
    capabilities: {
      completionProvider: { triggerCharacters: ["%"] },
      definitionProvider: true,
      documentHighlightProvider: true,
    },

    diagnose: async (document) => {
      const { uri, text } = document;
      documents.set(uri, document);
      await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS));
      return compiler.exclusive(async () => {
        // The host has a newer text: that one is checked.
        if (documents.get(uri) !== document) return [];
        const { source, found } = await check(uri, text);
        if (found.some((m) => m.severity === "error")) return diagnostics(found, source);
        // What Flang has not got yet it says only when it makes code.
        const lowered = await compiler.flang(source, ["-emit-hlfir", "-o", "listing"]);
        return diagnostics(said(lowered, source), source);
      });
    },

    hover: async ({ uri, text }, position) => {
      const { path, line, scopes } = await at(uri, text, position);
      const declared = path.length === 0 ? undefined : scopes?.declaration(path, line);
      if (declared) return fence(declared);
      const [name = ""] = path.map((word) => word.toLowerCase());
      const ways = path.length === 1 ? names.intrinsics[name] : undefined;
      if (!ways) return null;
      const calls = ways.map((given) => `${name}(${given})`).join("\n");
      return `${fence(calls)}\nA procedure that Fortran has itself.`;
    },

    completion: async ({ uri, text }, position): Promise<CompletionItem[]> => {
      const line = sourceOf(text).line(position.line).slice(0, position.character);
      // In a text or a comment.
      if (/['"!]/.test(line.replace(/'[^']*'|"[^"]*"/g, ""))) return [];
      const scopes = await scopesOf(uri, text);
      const item = (label: string, kind: keyof typeof KIND, detail?: string): CompletionItem => ({
        label,
        kind: KIND[kind],
        ...(detail === undefined ? {} : { detail }),
      });
      const declared = (found: { name: string; kind: Kind; text: string }[] = []) =>
        found.map(({ name, kind, text }) => item(name, kind, text.split("\n")[0]));
      // `p%x`, `list(i)%next%`: the components.
      const before = /%\s*\w*$/.exec(line);
      if (before)
        return declared(
          scopes?.members(
            pathAt(line, line.slice(0, before.index).trimEnd().length),
            position.line,
          ),
        );
      const own = declared(scopes?.at(position.line));
      const taken = new Set(own.map((i) => i.label));
      return [
        ...own,
        ...Object.entries(names.intrinsics)
          .filter(([name]) => !taken.has(name))
          .map(([name, [ways]]) => item(name, "intrinsic", `${name}(${ways})`)),
        ...names.keywords
          .filter((word) => !taken.has(word) && !(word in names.intrinsics))
          .map((word) => item(word, "keyword")),
      ];
    },

    requests: {
      "textDocument/definition": async (params) => {
        const { uri, source, path, line, scopes } = await asked(params);
        if (path.length === 0 || !scopes) return null;
        const range = scopes.definition(path, line, await placesOf(source));
        return range ? { uri, range } : null;
      },
      "textDocument/documentHighlight": async (params) => {
        const { path, line, scopes } = await asked(params);
        return path.length === 0
          ? []
          : (scopes?.uses(path, line) ?? []).map((range) => ({ range }));
      },
    },
  });
}

world.starting(start());
