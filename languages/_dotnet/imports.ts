/**
 * The import that a type of .NET's library needs (`using System.Text;`, `open System.Text`): a quick fix where the
 * compiler does not know the type's name, and an edit that comes with the name in completion. The types are known by
 * the ids of the library's documentation (./documentation.ts), which the editor's worker holds anyway.
 */
import { positionAt, type Range } from "@paidia/protocol";
import type { CompletionItem, Diagnostic, TextDocument } from "@paidia/worker";
import type { Config } from "./files.ts";

export interface Edit {
  range: Range;
  newText: string;
}

const LANGUAGES = {
  csharp: {
    importing: (namespace: string) => `using ${namespace};`,
    /** What an import can stand behind. A `using` that declares a variable is none. */
    head: /(?:global\s+)?using\s+(?:static\s+)?[\w.]+(?:\s*=[^;]+)?;(?:[ \t]*\/\/.*)?/y,
    /** The compiler's codes for a name it does not know. */
    unknown: ["CS0103", "CS0246"],
  },
  fsharp: {
    importing: (namespace: string) => `open ${namespace}`,
    head: /(?:open|module|namespace)\b[^=\n]*$/my,
    unknown: ["FS0039"],
  },
};

/** Blanks, comments and directives. */
const NOTHING = /(?:\s|\/\/.*|#.*|\/\*[\s\S]*?\*\/|\(\*[\s\S]*?\*\))*/y;

/** The namespaces that have a type of a name, by that name. */
function typesOf(documentation: Record<string, string>[]) {
  const types = new Map<string, string[]>();
  for (const id of documentation.flatMap((some) => Object.keys(some))) {
    const [, namespace = "", name = ""] = /^T:([\w.]+)\.(\w+)(?:`\d+)?$/.exec(id) ?? [];
    // Those of `Microsoft` are for tools, Visual Basic, and F#, which opens them itself.
    if (name === "" || namespace.startsWith("Microsoft.")) continue;
    const isNested = documentation.some((some) => Object.hasOwn(some, `T:${namespace}`));
    const others = types.get(name) ?? [];
    if (!isNested && !others.includes(namespace)) types.set(name, [...others, namespace]);
  }
  return types;
}

export class Imports {
  readonly #language;
  readonly #documentation;
  /** Made when first asked for: it reads some 60 000 ids. */
  #types: ReturnType<typeof typesOf> | undefined;

  constructor(language: Config["language"], documentation: Record<string, string>[]) {
    this.#language = LANGUAGES[language];
    this.#documentation = documentation;
  }

  get #known() {
    this.#types ??= typesOf(this.#documentation);
    return this.#types;
  }

  /** The edit that imports a namespace: behind the imports that the text begins with, else before the reader's
   * code. Nothing where hidden code is in the way. */
  #edit({ text, codeStart }: Pick<TextDocument, "text" | "codeStart">) {
    const { head, importing } = this.#language;
    let [at, after] = [0, 0];
    for (;;) {
      NOTHING.lastIndex = at;
      NOTHING.test(text);
      head.lastIndex = NOTHING.lastIndex;
      if (!head.test(text)) break;
      at = after = head.lastIndex;
    }
    if (NOTHING.lastIndex < codeStart) return undefined;
    const isBehind = after > codeStart;
    const place = positionAt(text, isBehind ? after : codeStart);
    return (namespace: string): Edit => ({
      range: { start: place, end: place },
      newText: isBehind ? `\n${importing(namespace)}` : `${importing(namespace)}\n`,
    });
  }

  /** The quick fixes for problems of a document: imports, and the names that the F# compiler proposes. */
  fixes(document: TextDocument, problems: Diagnostic[]) {
    const { importing, unknown } = this.#language;
    const edit = this.#edit(document);
    const lines = document.text.split("\n");
    const found = problems.flatMap((problem) => {
      if (!unknown.includes(String(problem.code))) return [];
      const { start } = problem.range;
      const before = lines[start.line]?.slice(0, start.character) ?? "";
      const after = lines[start.line]?.slice(start.character) ?? "";
      // F# has a namespace `Math` of its own, so of `Math.Sqrt` it misses the second name.
      const [name = ""] = /(?<![\w.])Math(?=\.$)/.exec(before) ?? /^\w+/.exec(after) ?? [];
      const isWhole = name === "Math" || !before.endsWith(".");
      const namespaces = [name, `${name}Attribute`].flatMap((one) => this.#known.get(one) ?? []);
      const fix = (title: string, change: Edit) => ({
        title,
        kind: "quickfix",
        diagnostics: [problem],
        edit: { changes: { [document.uri]: [change] } },
      });
      const [, proposed = ""] = problem.message.split("Maybe you want one of the following:");
      return [
        ...(edit && isWhole ? namespaces.map((one) => fix(importing(one), edit(one))) : []),
        ...proposed
          .split("\n")
          .map((one) => one.trim())
          .filter((one) => one !== "")
          .map((one) => fix(`Change to “${one}”`, { range: problem.range, newText: one })),
      ];
    });
    // The C# compiler says of an attribute twice that it does not know it, with and without the end of its name.
    return [...new Map(found.map((one) => [one.title, one])).values()];
  }

  /** The types that begin with the word before an offset and need an import, for where a type can stand; `offered`
   * is what needs none. */
  completion(document: TextDocument, offset: number, offered: CompletionItem[]): CompletionItem[] {
    const [word] = /(?<![\w.])[A-Z]\w*$/.exec(document.text.slice(0, offset)) ?? [];
    const edit = this.#edit(document);
    if (!word || !edit) return [];
    const seen = new Set(offered.map(({ label }) => label.replace(/<.*/, "")));
    return [...this.#known].flatMap(([label, namespaces]) =>
      !label.startsWith(word) || seen.has(label)
        ? []
        : namespaces.map((namespace) => ({
            label,
            kind: 7,
            detail: namespace,
            // Behind the names that need none.
            sortText: `zz${label}`,
            additionalTextEdits: [edit(namespace)],
          })),
    );
  }
}
