/**
 * The language worker of the Forth package: warnings on the program before it
 * runs (scan.ts), hover and completion for Gforth's words (`words.json`,
 * table.ts) and the program's own, and the definition of one. It never runs
 * the program: Forth compiles by running.
 */
import { type CompletionItem, type Position, serve } from "@paidia/worker";
import { type Definition, rangeOf, type Scan, scan, type Token } from "./scan.ts";
import { known, signature, type Word, type Words } from "./word.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** LSP's completion item kinds: a function, a variable. */
const FUNCTION = 3;
const VARIABLE = 6;

const fence = (code: string) => `\`\`\`forth\n${code}\n\`\`\``;

function describe(word: Word): string {
  const page = word.url ? `[Forth standard](${word.url})` : "";
  return [word.summary, page].filter(Boolean).join(" ");
}

/** The word that holds `position`, or ends there; none in a comment or a text. */
function wordAt({ words }: Scan, { line, character }: Position): Token | undefined {
  return words.find(
    (w) => w.line === line && w.character <= character && character <= w.character + w.text.length,
  );
}

/** Whether a word written at `position` is code: not in a comment or a text. */
function isCode(text: string, position: Position, forth: ReturnType<typeof known>): boolean {
  const lines = text.split("\n");
  const line = lines[position.line] ?? "";
  lines[position.line] = `${line.slice(0, position.character)}X${line.slice(position.character)}`;
  return wordAt(scan(lines.join("\n"), forth), position) !== undefined;
}

/** The definition a word means: the newest before it. Capitals do not count. */
function definitionOf(found: Scan, { text, line }: Token): Definition | undefined {
  const all = found.definitions.filter((d) => d.text.toUpperCase() === text.toUpperCase());
  return all.findLast((d) => d.line <= line) ?? all[0];
}

async function start() {
  const shipped = (await fetch("words.json").then((r) => r.json())) as Words;
  const list = shipped.words;
  const words = new Map(list.map((word) => [word.name.toUpperCase(), word]));
  const forth = known(shipped);
  /** The open documents, for the requests that name one by its URI alone. */
  const open = new Map<string, string>();

  serve({
    name: "forth",
    capabilities: { completionProvider: {}, definitionProvider: true },
    diagnose: ({ uri, text }) => {
      open.set(uri, text);
      return scan(text, forth).problems.map(({ token, message }) => ({
        range: rangeOf(token),
        severity: 2,
        source: "forth",
        message,
      }));
    },

    hover: ({ text }, position) => {
      const found = scan(text, forth);
      const word = wordAt(found, position);
      if (!word) return null;
      const defined = definitionOf(found, word);
      if (defined) return `${fence(defined.source)}\nDefined in this program.`;
      const builtin = words.get(word.text.toUpperCase());
      return builtin ? `${fence(signature(builtin))}\n${describe(builtin)}` : null;
    },

    completion: ({ text }, position): CompletionItem[] => {
      if (!isCode(text, position, forth)) return [];
      const found = scan(text, forth);
      const word = wordAt(found, position);
      const at = { ...position };
      const range = word ? { start: rangeOf(word).start, end: at } : { start: at, end: at };
      const typed = word?.text.slice(0, position.character - word.character) ?? "";
      // The standard's words in small letters where the program writes them so.
      const small = /[a-z]/i.test(typed)
        ? !/[A-Z]/.test(typed)
        : found.words.some((w) => /[a-z]/.test(w.text) && words.has(w.text.toUpperCase()));
      const item = (label: string, kind: number, more: Partial<CompletionItem>) => ({
        label,
        kind,
        textEdit: { range, newText: label },
        ...more,
      });
      const own = found.definitions.filter(
        (d) =>
          d.line < position.line ||
          (d.line === position.line && d.character < range.start.character),
      );
      return [
        ...[...new Map(own.map((d) => [d.text, d])).values()].map((d) =>
          item(d.text, d.by === ":" ? FUNCTION : VARIABLE, {
            detail: d.effect ? `( ${d.effect} )` : d.source,
          }),
        ),
        ...list.map((w) =>
          item(small ? w.name.toLowerCase() : w.name, FUNCTION, {
            detail: signature(w).slice(w.name.length + 1),
            documentation: { kind: "markdown", value: describe(w) },
          }),
        ),
      ];
    },

    requests: {
      "textDocument/definition": (params) => {
        const { textDocument, position } = params as {
          textDocument: { uri: string };
          position: Position;
        };
        const text = open.get(textDocument.uri);
        if (text === undefined) return null;
        const found = scan(text, forth);
        const word = wordAt(found, position);
        const defined = word && definitionOf(found, word);
        return defined ? { uri: textDocument.uri, range: rangeOf(defined) } : null;
      },
    },
  });
}

world.starting(start());
