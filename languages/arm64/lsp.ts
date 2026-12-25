/**
 * The language worker of the ARM package: LLVM's assembler (assembler.ts) reads
 * the text, so an error is the one a run would report. Hover and completion know
 * the instructions, directives and registers (instructions.ts) and the names the
 * text defines (scan.ts). It never runs the program.
 */
import { type CompletionItem, type Position, serve, type Server } from "@paidia/worker";
import { change, CONDITIONS, condition, DIRECTIVES, help, INSTRUCTIONS } from "./instructions.ts";
import type { Assembler } from "./assembler.ts";
import { loadAssembler } from "./load.ts";
import { definitionOf, definitions, wordAt } from "./scan.ts";

/** LSP's completion item kinds. */
const KIND = { function: 3, variable: 6, keyword: 14, constant: 21, value: 12 } as const;

const fence = (code: string) => `\`\`\`arm64\n${code}\n\`\`\``;

/** The instructions that take a condition as their last operand. */
const CONDITIONAL = /^(cs|cinc|cinv|cneg|ccm)/;

function hover(text: string, position: Position): string | null {
  const word = wordAt(text, position);
  if (!word?.text) return null;
  const own = definitionOf(text, word.text, position.line);
  if (own && !(word.first && help(word.text)))
    return `${fence(own.source)}\n${{ label: "A label", constant: "A constant", macro: "A macro" }[own.kind]}, defined on line ${own.line + 1}.`;
  const when = !word.first && CONDITIONAL.test(word.of ?? "") ? condition(word.text) : undefined;
  if (when) return `${fence(word.text)}\nAfter \`cmp a, b\`: ${when}.`;
  const line = text.split("\n")[position.line]?.slice(0, word.range.start.character) ?? "";
  const before = /([^\s,[]+)\s*,\s*$/.exec(line)?.[1] ?? "";
  const changed = word.first ? undefined : change(word.text, before);
  if (changed) return `${fence(changed.form)}\n${changed.summary}`;
  const known = help(word.text);
  return known ? `${fence(known.forms.join("\n"))}\n${known.summary}` : null;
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
  const known = (name: string, kind: number) => {
    const found = help(name);
    return item(name, kind, found?.forms[0], found?.summary);
  };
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
      ...Object.keys(INSTRUCTIONS)
        .filter((name) => name !== "b.cond")
        .map((name) => known(name, KIND.keyword)),
      ...Object.keys(CONDITIONS).map((name) => known(`b.${name}`, KIND.keyword)),
      ...Object.keys(DIRECTIVES).map((name) => known(name, KIND.keyword)),
    ];
  return [
    ...own
      .filter((d) => d.kind !== "macro")
      .map((d) => item(d.name, d.kind === "label" ? KIND.variable : KIND.constant, d.source)),
    ...(CONDITIONAL.test(word.of ?? "")
      ? Object.entries(CONDITIONS).map(([name, when]) => item(name, KIND.value, when))
      : []),
    ...(word.of === "mrs" || word.of === "msr"
      ? ["console", "cycles", "nzcv"].map((name) => known(name, KIND.value))
      : []),
    ...["x", "w"].flatMap((size) =>
      Array.from({ length: 31 }, (_, i) => known(`${size}${i}`, KIND.variable)),
    ),
    ...["sp", "xzr", "wzr", "fp", "lr"].map((name) => known(name, KIND.variable)),
  ];
}

const start = (assembler: Assembler): Server => ({
  name: "llvm",
  capabilities: { completionProvider: { triggerCharacters: ["."] } },
  diagnose: ({ text }) =>
    assembler.assemble(text).problems.map((problem) => ({ ...problem, source: "llvm" })),
  hover: ({ text }, position) => hover(text, position),
  completion: ({ text }, position) => completion(text, position),
  requests: {
    "textDocument/definition": ({ position }, _signal, { uri, text }) => {
      const word = wordAt(text, position);
      const found = word?.text ? definitionOf(text, word.text, position.line) : undefined;
      if (!found) return null;
      const start = { line: found.line, character: found.character };
      return {
        uri,
        range: { start, end: { ...start, character: start.character + found.name.length } },
      };
    },
  },
});

serve(loadAssembler().then(start));
