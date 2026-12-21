/**
 * The language worker of the WebAssembly package. wasm-tools (compiler.ts)
 * parses and validates the text after each change: the diagnostics are its
 * own, a parse error at its token and a validation error at the instruction it
 * found it in, one for each function. Hover and completion know every
 * instruction of the standard (`instructions.json`, instructions.ts) and the
 * names the text declares (scan.ts), which also answer go to definition.
 *
 * Modules run in the other worker (run.ts): one that never ends restarts that
 * one and not the editor's.
 */
import { type CompletionItem, type Position, serve } from "@paidia/worker";
import { loadCompiler } from "./compiler.ts";
import type { Entry } from "./instruction.ts";
import { type Declaration, declarationAt, inComment, scan, tokenAt, visible } from "./scan.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** LSP's completion item kinds. */
const KIND: Record<Declaration["kind"] | "keyword" | "instruction", number> = {
  func: 3,
  param: 6,
  local: 6,
  label: 18,
  global: 6,
  memory: 9,
  table: 9,
  type: 7,
  elem: 12,
  data: 12,
  tag: 23,
  field: 5,
  keyword: 14,
  instruction: 14,
};

/** The words of a module's fields, beside the instructions. */
const KEYWORDS = [
  ...["module", "type", "rec", "sub", "final", "func", "param", "result", "local", "import"],
  ...["export", "global", "mut", "memory", "data", "table", "elem", "item", "offset", "start"],
  ...["tag", "field", "struct", "array", "ref", "then", "catch", "catch_ref", "catch_all"],
  ...["catch_all_ref", "declare", "i32", "i64", "f32", "f64", "v128", "i8", "i16", "funcref"],
  ...["externref", "anyref", "eqref", "i31ref", "structref", "arrayref", "exnref", "null"],
];

function offsetOf(text: string, position: Position): number {
  let offset = 0;
  for (let line = 0; line < position.line; line++) {
    const next = text.indexOf("\n", offset);
    if (next < 0) return text.length;
    offset = next + 1;
  }
  return Math.min(offset + position.character, text.length);
}

function positionOf(text: string, offset: number): Position {
  const before = text.slice(0, offset);
  const line = before.split("\n").length - 1;
  return { line, character: offset - (before.lastIndexOf("\n") + 1) };
}

const fence = (code: string) => `\`\`\`wat\n${code}\n\`\`\``;

const head = (i: Entry) => [i.name, i.immediates].filter(Boolean).join(" ");

function describe(i: Entry): string {
  const bytes = i.opcode.split(" ").map((byte) => `\`${byte}\``);
  const facts = [
    ...(i.type ? [`Type \`${i.type}\``] : []),
    `${i.type ? "opcode" : "Opcode"} ${bytes.join(" ")}`,
    ...(i.since > 1 ? [`since WebAssembly ${i.since}.0`] : []),
  ];
  return `${i.summary}\n\n${facts.join(", ")}.`;
}

async function start() {
  const [compiler, entries] = await Promise.all([
    loadCompiler(),
    fetch("instructions.json").then((r) => r.json() as Promise<Entry[]>),
  ]);
  const instructions = new Map(entries.map((entry) => [entry.name, entry]));
  /** The open documents, for the requests that name one by its URI alone. */
  const open = new Map<string, string>();

  serve({
    name: "wat",
    capabilities: {
      completionProvider: { triggerCharacters: [".", "$"] },
      definitionProvider: true,
    },
    diagnose: ({ uri, text }) => {
      open.set(uri, text);
      return compiler
        .analyse(text)
        .diagnostics.map((p) => ({ ...p, severity: 1, source: "wasm-tools" }));
    },

    hover: ({ text }, position) => {
      const offset = offsetOf(text, position);
      const scanned = scan(text);
      const word = scanned.tokens[tokenAt(scanned.tokens, offset)];
      if (word?.type !== "word") return null;
      const found = instructions.get(word.text);
      if (found) return `${fence(head(found))}\n${describe(found)}`;
      const declared = declarationAt(scanned, offset);
      if (!declared) return null;
      return `${fence(declared.signature)}\nDeclared in this module.`;
    },

    completion: ({ text }, position): CompletionItem[] => {
      const offset = offsetOf(text, position);
      if (inComment(text, offset)) return [];
      const scanned = scan(text);
      const index = scanned.tokens.findIndex((t) => t.start < offset && offset <= t.end);
      const token = scanned.tokens[index];
      if (token?.type === "string") return [];
      const typed = token?.type === "word" ? token : undefined;
      const range = {
        start: positionOf(text, typed?.start ?? offset),
        end: positionOf(text, typed?.end ?? offset),
      };
      const item = (label: string, kind: number, more: Partial<CompletionItem>) => ({
        label,
        kind,
        textEdit: { range, newText: label },
        ...more,
      });
      const previous = typed
        ? scanned.tokens[index - 1]
        : scanned.tokens.findLast((t) => t.end <= offset);
      const names = visible(
        scanned,
        offset,
        previous?.type === "word" && !previous.text.startsWith("$") ? previous.text : "",
      )
        // The name being typed may declare itself.
        .filter((d) => d.start !== typed?.start)
        .map((d) => item(d.name, KIND[d.kind], { detail: d.signature }));
      if (typed?.text.startsWith("$")) return names;
      return [
        ...names,
        ...entries.map((i) =>
          item(i.name, KIND.instruction, {
            ...(i.type ? { detail: i.type } : {}),
            documentation: { kind: "markdown", value: describe(i) },
          }),
        ),
        ...KEYWORDS.filter((k) => !instructions.has(k)).map((k) => item(k, KIND.keyword, {})),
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
        const declared = declarationAt(scan(text), offsetOf(text, position));
        if (!declared) return null;
        return {
          uri: textDocument.uri,
          range: {
            start: positionOf(text, declared.start),
            end: positionOf(text, declared.end),
          },
        };
      },
    },
  });
}

world.starting(start());
