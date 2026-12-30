/**
 * The language worker of the GLSL package: glslang's messages while the reader types, what the language's functions
 * and the reader's own names are (hover, completion, the parameters of a call), and where a name is declared.
 */
import { type CompletionItem, type Position, serve } from "@paidia/worker";
import { type Comments, commentAbove, placeOf } from "../own-names.ts";
import { check } from "./khronos.ts";
import { callAt, declarationOf, type Name, namesOf } from "./names.ts";
import { problemsOf } from "./problems.ts";
import { bare, shaderOf } from "./program.ts";
import { type Built, FUNCTIONS, KEYWORDS, TYPES, VALUES } from "./words.ts";

declare const __GLSLANG_VERSION__: string;

const COMMENTS: Comments = { line: /^\/\//, block: ["/*", "*/"] };
const signature = (name: string, { gives, takes }: Built) =>
  `${gives} ${name}(${takes.join(", ")})`;
const said = (head: string, words: string) =>
  `\`\`\`glsl\n${head}\n\`\`\`${words ? `\n\n${words}` : ""}`;
const offsetOf = (text: string, { line, character }: Position) =>
  text.split("\n").slice(0, line).join("\n").length + (line > 0 ? 1 : 0) + character;

/** The name at a place, unless it is a part of a value (`p.x`), a number or a comment. */
function wordAt(text: string, position: Position): string | undefined {
  const code = bare(text);
  let from = offsetOf(text, position);
  let to = from;
  while (/\w/.test(code[from - 1] ?? "")) from--;
  while (/\w/.test(code[to] ?? "")) to++;
  const word = code.slice(from, to);
  return /^[a-zA-Z_]/.test(word) && code[from - 1] !== "." ? word : undefined;
}

/** An entry of a table, and nothing for a name such as `constructor`, which every object has. */
const entry = <T>(table: Record<string, T>, name: string): T | undefined =>
  Object.hasOwn(table, name) ? table[name] : undefined;

/** What the reader's own names say: how each is declared, and the comment above it. */
const own = (text: string, { name, declared, line }: Name) =>
  said(declared === "" ? name : declared, commentAbove(text, line, COMMENTS));

const KIND = { function: 3, variable: 6, type: 22, keyword: 14 };

serve({
  name: "glsl",
  version: __GLSLANG_VERSION__,
  capabilities: { signatureHelpProvider: { triggerCharacters: ["(", ","] } },
  diagnoseAfter: 150,
  diagnose: async ({ text }) => {
    // An empty editor is no mistake yet.
    if (bare(text).trim() === "") return [];
    const { shader, faults } = shaderOf(text);
    return problemsOf(shader, faults, await check(shader), text);
  },
  hover: ({ text }, position) => {
    const word = wordAt(text, position);
    if (!word) return null;
    const name = declarationOf(namesOf(text), word, position.line);
    if (name) return own(text, name);
    const built = entry(FUNCTIONS, word);
    if (built) return said(signature(word, built), built.words);
    const value = entry(VALUES, word);
    if (value) return said(`${value.type} ${word}`, value.words);
    const words = entry(TYPES, word) ?? entry(KEYWORDS, word);
    return words ? said(word, words) : null;
  },
  completion: ({ text }, position) => {
    // What stands before the cursor, with a letter after it, which is blank in a comment.
    const before = bare(`${text.slice(0, offsetOf(text, position))}x`)
      .split("\n")
      .at(-1);
    // Nothing for a comment, a part of a vector, a number or a directive.
    if (!before?.endsWith("x") || /(?:\.\w*|\b\d\w*|^\s*#.*)$/.test(before)) return [];
    const items = new Map<string, CompletionItem>();
    for (const [label, built] of Object.entries(FUNCTIONS))
      items.set(label, {
        label,
        kind: KIND.function,
        detail: signature(label, built),
        documentation: built.words,
      });
    for (const [label, { type, words }] of Object.entries(VALUES))
      items.set(label, { label, kind: KIND.variable, detail: type, documentation: words });
    for (const [label, words] of Object.entries(TYPES))
      items.set(label, { label, kind: KIND.type, documentation: words });
    for (const [label, words] of Object.entries(KEYWORDS))
      items.set(label, { label, kind: KIND.keyword, documentation: words });
    for (const { name, declared, takes, line } of namesOf(text))
      if (line <= position.line)
        items.set(name, {
          label: name,
          kind: takes ? KIND.function : KIND.variable,
          detail: declared,
        });
    return [...items.values()];
  },
  requests: {
    "textDocument/signatureHelp": ({ position }, _signal, document) => {
      if (!document) return null;
      const call = callAt(document.text, offsetOf(document.text, position));
      if (!call) return null;
      const name = declarationOf(namesOf(document.text), call.name, position.line);
      const built = entry(FUNCTIONS, call.name);
      const takes = name?.takes ?? built?.takes;
      if (!takes) return null;
      const label = name?.takes ? name.declared : signature(call.name, built as Built);
      return {
        signatures: [
          {
            label,
            parameters: takes.map((one) => ({ label: one })),
            ...(!name && built && { documentation: built.words.replaceAll("`", "") }),
          },
        ],
        activeSignature: 0,
        activeParameter: Math.min(call.argument, Math.max(takes.length - 1, 0)),
      };
    },
    "textDocument/definition": ({ position }, _signal, document) => {
      const word = document && wordAt(document.text, position);
      const name = word && declarationOf(namesOf(document.text), word, position.line);
      return name ? placeOf(document, name.line, name.name) : null;
    },
  },
});
