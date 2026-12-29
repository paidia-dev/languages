/** What the .NET packages' checks share: a package started as the sandbox frame starts it, and asked. */
import { type ProduceOptions, startPackage } from "@paidia/core/conformance";
import { applyChanges, type Diagnostic, type Item } from "@paidia/protocol";

export interface Range {
  start: { line: number; character: number };
  end: { line: number; character: number };
}

interface Edits {
  changes: Record<string, { range: Range; newText: string }[]>;
}

export interface Answer {
  status: string;
  items: Item[];
  out: string;
  err: string;
  diagnostics: Diagnostic[];
}

export async function started(dir: string, roles?: ("lsp" | "outputs")[]) {
  const pkg = await startPackage(dir, { variant: 0, ...(roles && { roles }) });
  let documents = 0;
  const open = (text: string) => pkg.open(text, { uri: `playground:///check/${++documents}` });

  /** Asks the editor about the place of `|` in a text, which the document has without it. */
  async function ask<T>(method: string, marked: string, more: object = {}) {
    const place = marked.indexOf("|");
    const before = marked.slice(0, place).split("\n");
    const text = marked.slice(0, place) + marked.slice(place + 1);
    const uri = open(text);
    const position = { line: before.length - 1, character: (before.at(-1) ?? "").length };
    const params = { textDocument: { uri }, position, ...more };
    const answer = await pkg.request(`textDocument/${method}`, params, { timeoutMs: 120_000 });
    return { answer: answer as T, uri, text };
  }
  /** A text with the edits of an answer, the last one first, so that none moves another's place. */
  const edited = (text: string, uri: string, { changes }: Edits) =>
    applyChanges(
      text,
      (changes[uri] ?? []).toReversed().map(({ range, newText }) => ({ range, text: newText })),
    );

  async function produce(
    output: string,
    text: string,
    { firstLine = 0, ...more }: Record<string, unknown> & { firstLine?: number } = {},
    told: ProduceOptions = {},
  ): Promise<Answer> {
    const uri = open(text);
    const { status, items } = await pkg.produce(
      {
        output,
        textDocument: { uri, text, firstLine },
        trigger: output === "run" ? "run" : "demand",
        ...more,
      },
      { timeoutMs: 240_000, ...told },
    );
    pkg.notify("textDocument/didClose", { textDocument: { uri } });
    const printed = (stream: string) =>
      items
        .filter((i) => i.kind === "text/x-ansi")
        .map((i) => i.data as { stream: string; text: string })
        .filter((d) => d.stream === stream)
        .map((d) => d.text)
        .join("");
    const diagnostics = items
      .filter((i) => i.kind === "application/vnd.playground.diagnostics+json")
      .flatMap((i) => i.data as Answer["diagnostics"]);
    return { status, items, out: printed("stdout"), err: printed("stderr"), diagnostics };
  }

  let failed = 0;
  return {
    /** The answer of the editor for the place of `|` in a text. */
    at: async <T>(method: string, marked: string) => (await ask<T>(method, marked)).answer,
    /** Where a text has the name at `|`, as `line:character`. */
    async places(marked: string, includeDeclaration = true) {
      const context = { includeDeclaration };
      const { answer } = await ask<{ range: Range }[]>("references", marked, { context });
      return answer.map(({ range: { start } }) => `${start.line}:${start.character}`);
    },
    /** A text in which the name at `|` has another one, or why the editor does not rename it. */
    async renamed(marked: string, newName: string) {
      try {
        const { answer, text, uri } = await ask<Edits>("rename", marked, { newName });
        return edited(text, uri, answer);
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    },
    /** The quick fixes for all that a text has wrong: the title of each, and the text after it. */
    async fixes(text: string) {
      const uri = open(text);
      const diagnostics = await pkg.diagnostics(uri);
      const place = { line: 0, character: 0 };
      const params = { textDocument: { uri }, range: { start: place, end: place } };
      const fixes = await pkg.request("textDocument/codeAction", {
        ...params,
        context: { diagnostics },
      });
      return (fixes as { title: string; edit: Edits }[]).map(
        ({ title, edit }) => [title, edited(text, uri, edit)] as const,
      );
    },
    /** One part of a check; `end` leaves with what they came to. */
    async check(name: string, test: () => Promise<void>) {
      const start = performance.now();
      try {
        await test();
        console.log(`ok   ${name} (${Math.round(performance.now() - start)} ms)`);
      } catch (error) {
        failed++;
        console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
    end: () => process.exit(failed === 0 ? 0 : 1),
    pkg,
    open,
    produce,
    run: (
      text: string,
      more?: Record<string, unknown> & { firstLine?: number },
      told?: ProduceOptions,
    ) => produce("run", text, more, told),
  };
}
