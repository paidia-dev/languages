/**
 * The language worker of the Clingo package: clingo reads the program as the reader types, without
 * grounding or solving it (check.ts). Hover, completion and go to definition know the program's
 * predicates (program.ts) and clingo's own words (docs.ts). The run worker is a separate one
 * (run.ts): a long search never holds the editor.
 */
import type { Position, Range } from "@paidia/protocol";
import { type CompletionItem, type Document, serve } from "@paidia/worker";
import { Checker } from "./check.ts";
import { DOCS, SAME } from "./docs.ts";
import {
  type Mention,
  offsetAt,
  rangeOf,
  readProgram,
  type Statement,
  type Token,
  tokenAt,
  tokenize,
} from "./program.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** LSP's completion item kinds. */
const KIND = { function: 3, variable: 6, keyword: 14, constant: 21 } as const;
const SEVERITY = { error: 1, warning: 2, info: 3 } as const;

const fence = (code: string) => `\`\`\`clingo\n${code}\n\`\`\``;
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
/** Statements shown whole in a hover, and how long one may be. */
const SHOWN = 3;
const LONG = 400;

/** The words of clingo at a token: symbols that mean something by themselves are among them. */
const wordOf = (token: Token) => DOCS.get(SAME[token.text] ?? token.text);

/** What the program says about a predicate: its comment, and the rules that define it. */
function describe(text: string, statements: Statement[], signature: string): string {
  const defining = statements.filter((s) =>
    s.mentions.some((m) => m.defines && m.signature === signature),
  );
  const users = statements.filter(
    (s) => !defining.includes(s) && s.mentions.some((m) => m.signature === signature),
  );
  const shown = defining.slice(0, SHOWN).map((s) => {
    const source = text.slice(s.start, s.end);
    return source.length > LONG ? `${source.slice(0, LONG)} …` : source;
  });
  const comment = defining.find((s) => s.comment !== "")?.comment;
  const more = defining.length - shown.length;
  return [
    ...(shown.length > 0 ? [fence(shown.join("\n"))] : []),
    `**${signature}**${comment ? `: ${comment}` : ""}`,
    `${defining.length === 0 ? "No rule defines it here" : `Defined by ${count(defining.length, "statement")}${more > 0 ? `, ${more} not shown` : ""}`}${users.length > 0 ? `; used by ${count(users.length, "other")}` : ""}.`,
  ].join("\n\n");
}

function start(checker: Checker, version: string) {
  const texts = new Map<string, string>();

  /** The mention of a predicate at a place, and the program around it. */
  function mentionAt(text: string, offset: number): [Statement[], Mention | undefined] {
    const statements = readProgram(text);
    const mention = statements
      .flatMap((s) => s.mentions)
      .find((m) => m.token.start <= offset && offset <= m.token.end);
    return [statements, mention];
  }

  function hover({ text }: Document, position: Position): string | null {
    const offset = offsetAt(text, position);
    const token = tokenAt(tokenize(text), offset);
    if (!token || token.kind === "comment" || token.kind === "string") return null;
    const doc = wordOf(token.kind === "script" ? { ...token, text: "#script" } : token);
    if (doc) return `${fence(doc.usage)}\n${doc.text}`;
    const [statements, mention] = mentionAt(text, offset);
    return mention ? describe(text, statements, mention.signature) : null;
  }

  function completion({ text }: Document, position: Position): CompletionItem[] {
    const offset = offsetAt(text, position);
    const tokens = tokenize(text);
    const token = tokenAt(tokens, offset);
    if (token && ["comment", "string", "script"].includes(token.kind) && token.start < offset)
      return [];
    const words = [...DOCS].filter(([name]) => /^#?[a-z]/.test(name));
    const typed = token && token.start < offset ? text.slice(token.start, offset) : "";
    if (typed.startsWith("#")) {
      const range = rangeOf(text, (token as Token).start, offset);
      return words
        .filter(([name]) => name.startsWith("#"))
        .map(([name, { usage, text: value }]) => ({
          label: name,
          kind: KIND.keyword,
          detail: usage,
          documentation: { kind: "markdown", value },
          filterText: name,
          textEdit: { range, newText: name },
        }));
    }
    const statements = readProgram(text);
    const items = new Map<string, CompletionItem>();
    for (const statement of statements) {
      for (const { signature, name, token: own } of statement.mentions) {
        if (own === token || (own.start <= offset && offset <= own.end) || items.has(signature))
          continue;
        const arity = Number(signature.slice(signature.lastIndexOf("/") + 1));
        items.set(signature, {
          label: name,
          kind: KIND.function,
          detail: signature,
          documentation: { kind: "markdown", value: describe(text, statements, signature) },
          insertText: arity > 0 ? `${name}(` : name,
        });
      }
      const [first, second] = statement.tokens;
      if (first?.text === "#const" && second?.kind === "name")
        items.set(second.text, {
          label: second.text,
          kind: KIND.constant,
          detail: text.slice(statement.start, statement.end),
        });
      // The variables of the statement under the cursor.
      if (statement.start <= offset && offset <= statement.end)
        for (const { kind, text: name, start: at, end } of statement.tokens)
          if (kind === "variable" && name !== "_" && !(at <= offset && offset <= end))
            items.set(name, { label: name, kind: KIND.variable });
    }
    for (const [name, { usage, text: value }] of words)
      if (!items.has(name))
        items.set(name, {
          label: name,
          kind: KIND.keyword,
          detail: usage,
          documentation: { kind: "markdown", value },
        });
    return [...items.values()];
  }

  /** The first statement that defines the predicate at a place. */
  function definition(params: unknown): { uri: string; range: Range } | null {
    const { textDocument, position } = params as {
      textDocument: { uri: string };
      position: Position;
    };
    const text = texts.get(textDocument.uri);
    if (text === undefined) return null;
    const [statements, mention] = mentionAt(text, offsetAt(text, position));
    const target = statements
      .flatMap((s) => s.mentions)
      .find((m) => m.defines && m.signature === mention?.signature);
    return target
      ? { uri: textDocument.uri, range: rangeOf(text, target.token.start, target.token.end) }
      : null;
  }

  serve({
    name: "clingo",
    version,
    capabilities: {
      completionProvider: { triggerCharacters: ["#"] },
      definitionProvider: true,
    },
    diagnose: async ({ uri, text }) => {
      texts.set(uri, text);
      return (await checker.check(text)).map(({ severity, text: message, range }) => ({
        range,
        severity: SEVERITY[severity],
        source: "clingo",
        message,
      }));
    },
    hover,
    completion,
    requests: { "textDocument/definition": definition },
  });
}

world.starting(
  Promise.all([
    fetch("clingo.wasm")
      .then((r) => r.arrayBuffer())
      .then((bytes) => WebAssembly.compile(bytes)),
    fetch("config.json").then((r) => r.json() as Promise<{ version: string }>),
  ]).then(([module, { version }]) => start(new Checker(module), version)),
);
