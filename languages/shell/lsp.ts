/**
 * The language worker of the shell package: ShellCheck's findings as diagnostics, with its
 * fixes as code actions; hover from each command's own `--help` (help.ts) and docs.ts, and
 * completion of commands, keywords, and the script's functions and variables (scan.ts), whose
 * definitions it finds.
 *
 * Nothing of the script runs here: the run worker is a separate one (run.ts).
 */
import type { Range } from "@paidia/protocol";
import {
  type CompletionItem,
  type Position,
  serve,
  type Server,
  type TextDocument,
} from "@paidia/worker";
import { commentAbove, placeOf } from "../own-names.ts";
import { BUILTINS, KEYWORDS, PARAMETERS } from "./docs.ts";
import type { Finding } from "./findings.ts";
import type { Help } from "./help.ts";
import { definedAt, definitions, isCommand, wordAt } from "./scan.ts";
import { check } from "./shellcheck.ts";

/** LSP's completion item kinds. */
const KIND = { function: 3, variable: 6, module: 9, keyword: 14 } as const;

const fence = (code: string) => `\`\`\`shell\n${code}\n\`\`\``;

const lineOf = (text: string, line: number) => text.split("\n")[line] ?? "";

/** What a builtin, keyword or command is, as Markdown. */
function describe(help: Help, name: string): string | undefined {
  const summary = BUILTINS.get(name) ?? KEYWORDS.get(name);
  const own = Object.hasOwn(help, name) ? help[name] : undefined;
  if (summary !== undefined)
    return own ? `${fence(own.split("\n", 1)[0] ?? "")}\n${summary}` : summary;
  return own ? `\`\`\`text\n${own}\n\`\`\`` : undefined;
}

/** Where the script defines the function at `position`, or first sets the variable. */
function definition(document: TextDocument, position: Position) {
  const own = definedAt(document.text, position.line, position.character);
  return own ? placeOf(document, own.line, own.name) : null;
}

const COMMENTS = { line: /^#+(?!!)/ };

function hover(help: Help, text: string, position: Position): string | null {
  const line = lineOf(text, position.line);
  const word = wordAt(line, position.character);
  if (!word) return null;
  const own = definedAt(text, position.line, position.character);
  if (word.parameter) {
    if (/^[1-9]\d*$/.test(word.text)) return `Argument ${word.text} of the script or function.`;
    const known = PARAMETERS.get(word.text);
    if (known) return `${fence(`$${word.text}`)}\n${known}`;
    return own ? `${fence(`$${word.text}`)}\nFirst set on line ${own.line + 1}.` : null;
  }
  if (own)
    return [
      fence(`${own.name}()`),
      commentAbove(text, own.line, COMMENTS),
      `A function, defined on line ${own.line + 1}.`,
    ]
      .filter(Boolean)
      .join("\n\n");
  // An argument that is spelled as a command is not one.
  if (!isCommand(line, word.start) && !KEYWORDS.has(word.text)) return null;
  return describe(help, word.text) ?? null;
}

function completion(help: Help, text: string, position: Position): CompletionItem[] {
  const line = lineOf(text, position.line).slice(0, position.character);
  const typed = /(\$\{?[#!]?)?([\w.-]*)$/.exec(line);
  const item = (label: string, kind: number, documentation?: string): CompletionItem => ({
    label,
    kind,
    ...(documentation ? { documentation: { kind: "markdown", value: documentation } } : {}),
  });
  // The name being typed defines itself.
  const defined = definitions(text).filter(
    (d) => d.name !== typed?.[2] || d.line !== position.line,
  );
  if (typed?.[1])
    return [
      ...defined.filter((d) => d.kind === "variable").map((d) => item(d.name, KIND.variable)),
      ...[...PARAMETERS]
        .filter(([name]) => /^[A-Z]/.test(name))
        .map(([name, says]) => item(name, KIND.variable, says)),
    ];
  if (!isCommand(line, line.length - (typed?.[2]?.length ?? 0))) return [];
  return [
    ...defined.filter((d) => d.kind === "function").map((d) => item(d.name, KIND.function)),
    ...[...KEYWORDS].map(([name, says]) => item(name, KIND.keyword, says)),
    ...Object.keys(help)
      .filter((name) => /^\w/.test(name))
      .map((name) => item(name, KIND.function, describe(help, name))),
  ];
}

const overlaps = (a: Range, b: Range) =>
  (a.start.line - b.end.line || a.start.character - b.end.character) <= 0 &&
  (b.start.line - a.end.line || b.start.character - a.end.character) <= 0;

async function start(): Promise<Server> {
  const [shellcheck, help] = await Promise.all([
    fetch("shellcheck.wasm")
      .then((r) => r.arrayBuffer())
      .then((bytes) => WebAssembly.compile(bytes)),
    fetch("help.json").then((r) => r.json() as Promise<Help>),
  ]);
  /** The findings of each document as last checked, for its code actions. */
  const checked = new Map<string, Finding[]>();
  return {
    name: "shell",
    capabilities: {
      codeActionProvider: { codeActionKinds: ["quickfix"] },
      completionProvider: { triggerCharacters: ["$", "{"] },
    },
    diagnose: (document) => {
      const found = check(shellcheck, document.text, document.files);
      checked.set(document.uri, found);
      return found.map(({ fix: _, ...diagnostic }) => diagnostic);
    },
    hover: (document, position) => hover(help, document.text, position),
    completion: (document, position) => completion(help, document.text, position),
    requests: {
      "textDocument/definition": ({ position }, _, document) => definition(document, position),
      "textDocument/codeAction": ({ textDocument, range }) => {
        return (checked.get(textDocument.uri) ?? [])
          .filter((f) => overlaps(f.range, range))
          .flatMap(({ fix, ...diagnostic }) =>
            fix
              ? [
                  {
                    title: `Fix ${diagnostic.code}: ${diagnostic.message}`,
                    kind: "quickfix",
                    diagnostics: [diagnostic],
                    edit: { changes: { [textDocument.uri]: fix } },
                  },
                ]
              : [],
          );
      },
    },
  };
}

serve(start());
