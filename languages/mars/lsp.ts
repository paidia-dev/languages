/**
 * The language worker of the RISC-V and the MIPS package: the simulator's own assembler reads the
 * text, so an error is the one a run would report. Hover and completion know its instructions,
 * directives, registers and system calls, and the names the text defines (scan.ts). It never runs
 * the program.
 */
import { type CompletionItem, type Position, serve } from "@paidia/worker";
import { assemble } from "./assemble.ts";
import type { Dialect, Help } from "./dialect.ts";
import { DIALECTS } from "./dialects.ts";
import { instructions } from "./help.ts";
import { type Definition, definitionOf, definitions, wordAt } from "./scan.ts";
import { load } from "./simulator.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** LSP's completion item kinds. */
const KIND = { function: 3, variable: 6, value: 12, keyword: 14, constant: 21 } as const;

const DEFINED: Record<Definition["kind"], string> = {
  label: "A label",
  constant: "A constant",
  macro: "A macro",
};

function start({ dialect: id }: { dialect: Dialect["id"] }) {
  const dialect = DIALECTS[id];
  const simulator = load()();
  dialect.prepare(simulator);
  const known = instructions(simulator, dialect);

  const fence = (code: string) => `\`\`\`${id}\n${code}\n\`\`\``;
  /** What a word does, and in a text that cannot have it, what makes it one that can. */
  const said = ({ summary, other }: Help, text: string) =>
    other && dialect.width(text) === 32 ? `${summary} ${dialect.advice}.` : summary;
  const show = (help: Help, text: string) => `${fence(help.forms.join("\n"))}\n${said(help, text)}`;

  /** A register by any of its names. */
  const register = (name: string): string | undefined => {
    const own = [...dialect.whole, ...dialect.floating].find((names) => names.includes(name));
    const usual = own?.[0] ?? name;
    const summary = Object.hasOwn(dialect.registers, usual) ? dialect.registers[usual] : undefined;
    if (summary === undefined) return undefined;
    const others = own?.filter((other) => other !== name) ?? [];
    return `${fence(name)}\n${others.length > 0 ? `The register \`${others.join("`, `")}\`. ` : ""}${summary}`;
  };

  function hover(text: string, position: Position): string | null {
    const word = wordAt(text, position);
    if (!word?.text) return null;
    if (dialect.call.test(word.before)) {
      const call = dialect.calls[Number(word.text)];
      return call ? `System call ${word.text}, ${call.forms[0]}. ${call.summary}` : null;
    }
    const own = definitionOf(text, word.text);
    const instruction = known.get(word.text.toLowerCase());
    if (own && !(word.first && instruction))
      // Without its line: a page may have hidden ones before the reader's, of which this hears nothing.
      return `${fence(own.source)}\n${DEFINED[own.kind]}.`;
    if (word.first && instruction) return show(instruction, text);
    const directive = Object.hasOwn(dialect.directives, word.text)
      ? dialect.directives[word.text]
      : undefined;
    return directive ? show(directive, text) : (register(word.text) ?? null);
  }

  function completion(text: string, position: Position): CompletionItem[] {
    const word = wordAt(text, position);
    if (!word) return [];
    const range = { start: word.range.start, end: position };
    const item = (label: string, kind: number, detail?: string, summary?: string) => ({
      label,
      kind,
      textEdit: { range, newText: label },
      ...(detail ? { detail } : {}),
      ...(summary ? { documentation: { kind: "markdown" as const, value: summary } } : {}),
    });
    if (dialect.call.test(word.before))
      return Object.entries(dialect.calls).map(([number, { forms, summary }]) =>
        item(number, KIND.value, forms[0], summary),
      );
    const own = [
      ...new Map(
        definitions(text)
          // The name being typed defines itself.
          .filter((d) => d.line !== position.line || d.character !== range.start.character)
          .map((d) => [d.name, d]),
      ).values(),
    ];
    if (word.first)
      return [
        ...own.filter((d) => d.kind === "macro").map((d) => item(d.name, KIND.function, d.source)),
        ...[...known, ...Object.entries(dialect.directives)].map(([name, help]) =>
          item(name, KIND.keyword, help.forms[0], said(help, text)),
        ),
      ];
    return [
      ...own
        .filter((d) => d.kind !== "macro")
        .map((d) => item(d.name, d.kind === "label" ? KIND.variable : KIND.constant, d.source)),
      ...Object.entries(dialect.registers).map(([name, summary]) =>
        item(name, KIND.variable, undefined, summary),
      ),
    ];
  }

  /** The open documents, for the requests that name one by its URI alone. */
  const open = new Map<string, string>();

  serve({
    name: dialect.tool,
    capabilities: {
      completionProvider: { triggerCharacters: id === "mips" ? [".", "$"] : ["."] },
      definitionProvider: true,
    },
    diagnose: ({ uri, text }) => {
      open.set(uri, text);
      return assemble(simulator, dialect, text).problems.map((problem) => ({
        ...problem,
        source: dialect.tool,
      }));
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
        const word = wordAt(text, position);
        const found = word?.text ? definitionOf(text, word.text) : undefined;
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

world.starting(
  fetch("config.json")
    .then((response) => response.json() as Promise<{ dialect: Dialect["id"] }>)
    .then(start),
);
