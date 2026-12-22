/**
 * The language worker of the two x86-64 packages: the package's assembler (nasm.ts
 * or gnu.ts) reads the text, so an error is the one a run would report. Hover
 * and completion know the instructions, directives and registers
 * (instructions.ts) and the names the text defines (scan.ts). It never runs the
 * program.
 */
import { type CompletionItem, type Position, serve } from "@paidia/worker";
import { callName } from "./calls.ts";
import { DIRECTIVES, help, INSTRUCTIONS, PARTS, register } from "./instructions.ts";
import { loadAssembler, loadConfig } from "./load.ts";
import type { Assembler, Syntax } from "./program.ts";
import { definitionOf, definitions, isAtt, wordAt } from "./scan.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** LSP's completion item kinds. */
const KIND = { function: 3, variable: 6, keyword: 14, constant: 21 } as const;

/** Every register that completion offers. */
const REGISTERS = [
  ...Object.values(PARTS).flat(),
  ..."abcd".split("").map((name) => `${name}h`),
  ...["xmm", "ymm"].flatMap((name) => Array.from({ length: 16 }, (_, i) => `${name}${i}`)),
];

/** Where the number of a system call goes. */
const NUMBER = { nasm: /\b[re]ax\s*,\s*$/i, gnu: /\bmov[lq]?\s+\$?$/i } as const;

/** The hover and the completion of one package. */
function words(syntax: Syntax, language: string) {
  const fence = (code: string) => `\`\`\`${language}\n${code}\n\`\`\``;
  /** GNU's syntax marks a register and a number; NASM's names may have the same signs. */
  const bare = (word: string) => (syntax === "gnu" ? word.replace(/^[%$]/, "") : word);
  const directive = (word: string) => DIRECTIVES[syntax][word.toLowerCase()];

  function hover(text: string, position: Position): string | null {
    const word = wordAt(text, syntax, position);
    if (!word?.text) return null;
    const name = bare(word.text);
    const own = definitionOf(text, syntax, name, position.line);
    const known = help(name, syntax, isAtt(text, syntax, position.line));
    if (known && (word.first || !own)) return `${fence(known.form)}\n${known.summary}`;
    if (own)
      return `${fence(own.source)}\n${{ label: "A label", constant: "A constant", macro: "A macro" }[own.kind]} of this text.`;
    const [form, summary] = directive(name) ?? [];
    if (form) return `${fence(form)}\n${summary}`;
    const of = register(name);
    if (of) return `${fence(word.text)}\n${of}`;
    const line = text.split("\n")[position.line]?.slice(0, word.range.start.character) ?? "";
    const call = /^\d+$/.test(name) && NUMBER[syntax].test(line) && callName(Number(name));
    return call ? `${fence(word.text)}\nAs the number of a system call: \`${call}\`.` : null;
  }

  function completion(text: string, position: Position): CompletionItem[] {
    const word = wordAt(text, syntax, position);
    if (!word) return [];
    const range = { start: word.range.start, end: position };
    const item = (label: string, kind: number, detail?: string, summary?: string) => ({
      label,
      kind,
      textEdit: { range, newText: label },
      ...(detail ? { detail } : {}),
      ...(summary ? { documentation: { kind: "markdown" as const, value: summary } } : {}),
    });
    const att = isAtt(text, syntax, position.line);
    const own = [
      ...new Map(
        definitions(text, syntax)
          // The name being typed defines itself.
          .filter((d) => d.line !== position.line || d.character !== range.start.character)
          .map((d) => [d.name, d]),
      ).values(),
    ];
    const directives = Object.entries(DIRECTIVES[syntax]).map(([name, [form, summary]]) =>
      item(name, KIND.keyword, form, summary),
    );
    if (word.first)
      return [
        ...own.filter((d) => d.kind === "macro").map((d) => item(d.name, KIND.function, d.source)),
        ...[...INSTRUCTIONS.keys()].flatMap((name) => {
          const known = help(name, syntax, att);
          return known ? [item(name, KIND.keyword, known.form, known.summary)] : [];
        }),
        ...directives,
      ];
    return [
      ...own
        .filter((d) => d.kind !== "macro")
        .map((d) => item(d.name, d.kind === "label" ? KIND.variable : KIND.constant, d.source)),
      ...REGISTERS.map((name) =>
        item(att ? `%${name}` : name, KIND.variable, undefined, register(name)),
      ),
      ...(syntax === "nasm" ? directives : []),
    ];
  }
  return { hover, completion };
}

/** The open documents, for the requests that name one by its URI alone. */
const open = new Map<string, string>();

function start(assembler: Assembler, syntax: Syntax) {
  const { hover, completion } = words(syntax, syntax === "nasm" ? "x86-64" : "x86-64-gas");
  const source = syntax === "nasm" ? "nasm" : "llvm";
  serve({
    name: source,
    capabilities: {
      completionProvider: { triggerCharacters: [".", "%"] },
      definitionProvider: true,
    },
    diagnose: async ({ uri, text }) => {
      open.set(uri, text);
      const { problems } = await assembler.assemble(text);
      return problems.map((problem) => ({ ...problem, source }));
    },
    hover: ({ text }, position) => hover(text, position),
    completion: ({ text }, position) => completion(text, position),
    requests: {
      "textDocument/definition": (params) => {
        const { textDocument, position } = params as {
          textDocument: { uri: string };
          position: Position;
        };
        const text = open.get(textDocument.uri) ?? "";
        const name = wordAt(text, syntax, position)?.text.replace(
          syntax === "gnu" ? /^\$/ : "",
          "",
        );
        const found = name ? definitionOf(text, syntax, name, position.line) : undefined;
        if (!found) return null;
        const start = { line: found.line, character: found.character };
        return {
          uri: textDocument.uri,
          range: { start, end: { ...start, character: start.character + found.name.length } },
        };
      },
    },
  });
}

world.starting(loadConfig().then(async ({ syntax }) => start(await loadAssembler(syntax), syntax)));
