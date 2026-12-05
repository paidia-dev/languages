/**
 * The server of the logic packages: one script for all five (`logic`,
 * `linear-logic`, `modal-logic`, `lambda`, `calculus`), which differ by
 * `config.json` (the framework's docs/plan.md D37). It loads deduxit's WebAssembly module, then
 * speaks the protocol on `serve()`: diagnostics from deduxit's own parse and
 * type errors, hover and completion from the suite's vocabulary, and one
 * handler per output.
 *
 * `config.json`: `{ id, fragment, outputs }`. `fragment` is the default
 * fragment, which a cell's `% fragment: …` pragma overrides.
 */
import type { OutputDecl } from "@code-playgrounds/protocol";
import {
  type CompletionItem,
  type Diagnostic,
  type Document,
  type Position,
  serve,
} from "@code-playgrounds/worker";
import { calculusSuite } from "./calculus.ts";
import { type Doc, lineStarts, offsetAt, parseDocument } from "./document.ts";
import { resolve } from "./fragments.ts";
import { diagnosticOf, diagnosticsOf, failureItems, text } from "./items.ts";
import { lambda } from "./lambda.ts";
import { linear } from "./linear.ts";
import { modal } from "./modal.ts";
import { ordinary } from "./ordinary.ts";
import type { Suite, TokenDoc } from "./suite.ts";
import { Failure, load } from "./wasm.ts";

interface Config {
  id: string;
  fragment: string;
  outputs: OutputDecl[];
}

const SUITES: Record<string, Suite> = {
  logic: ordinary,
  "linear-logic": linear,
  "modal-logic": modal,
  lambda,
  calculus: calculusSuite,
};

/** The fragment of a cell: its pragma's, else the package's. */
function fragmentOf(
  suite: Suite,
  doc: Doc,
  fallback: string,
): { fragment: string } | { failure: Failure } {
  const words = doc.pragma?.words ?? [];
  const resolved = resolve(suite.vocabulary, words);
  if (!resolved) return { fragment: fallback };
  if ("name" in resolved) return { fragment: resolved.name };
  return {
    failure: new Failure("fragment", "invalid", resolved.error, {
      span: { start: resolved.start, end: resolved.end },
    }),
  };
}

/** The token of the suite that covers a column of a line: the longest match. */
function tokenAt(tokens: TokenDoc[], line: string, character: number): TokenDoc | undefined {
  let best: { token: TokenDoc; length: number } | undefined;
  for (const token of tokens)
    for (const symbol of token.symbols) {
      const alphanumeric = /^[A-Za-z0-9_]/.test(symbol);
      for (let at = line.indexOf(symbol); at >= 0; at = line.indexOf(symbol, at + 1)) {
        if (character < at || character >= at + symbol.length) continue;
        const before = line[at - 1] ?? " ";
        const after = line[at + symbol.length] ?? " ";
        if (alphanumeric && (/[A-Za-z0-9_']/.test(before) || /[A-Za-z0-9_']/.test(after))) continue;
        if (!best || symbol.length > best.length) best = { token, length: symbol.length };
      }
    }
  return best?.token;
}

async function start(): Promise<void> {
  const [config] = await Promise.all([
    fetch("config.json").then((r) => r.json() as Promise<Config>),
    load(),
  ]);
  const suite = SUITES[config.id];
  if (!suite) throw new Error(`no suite for ${config.id}`);
  // The package's default, written as a pragma writes it. One that names no
  // fragment makes the package unavailable, not every cell an error.
  const chosen = resolve(
    suite.vocabulary,
    config.fragment.split(/\s+/).map((text, i) => ({ text, start: i, end: i + 1 })),
  );
  if (!chosen || "error" in chosen)
    throw new Error(
      `the default fragment of ${config.id} is ${JSON.stringify(config.fragment)}: ${chosen?.error ?? "no fragment"}`,
    );
  const defaultFragment = chosen.name;

  const named = (document: Document) => {
    const doc = parseDocument(document.text);
    return { doc, chosen: fragmentOf(suite, doc, defaultFragment) };
  };

  serve({
    name: config.id,
    outputs: config.outputs,
    diagnose(document: Document): Diagnostic[] {
      const { doc, chosen } = named(document);
      if ("failure" in chosen) return [diagnosticOf(chosen.failure, doc)];
      if (doc.empty) return [];
      const failure = suite.check(doc, chosen.fragment);
      return failure ? [diagnosticOf(failure, doc)] : [];
    },
    hover(document: Document, position: Position): string | null {
      const { doc } = named(document);
      const starts = lineStarts(doc.source);
      const offset = offsetAt(doc.source, starts, position);
      const pragma = doc.pragma;
      if (pragma && offset >= pragma.from && offset <= pragma.to) {
        const word = pragma.words.find((w) => offset >= w.start && offset <= w.end);
        if (!word) return null;
        const resolved = resolve(suite.vocabulary, [word]);
        const name = resolved && "name" in resolved ? resolved.name : undefined;
        const detail = name ? suite.vocabulary.detail[name] : undefined;
        if (name && detail) return `**${name}**: ${detail}`;
        return null;
      }
      const line = doc.source.split("\n")[position.line] ?? "";
      const token = tokenAt(suite.tokens, line, position.character);
      return token ? `**${token.title}**: ${token.meaning}` : null;
    },
    completion(document: Document, position: Position): CompletionItem[] {
      const { doc } = named(document);
      const starts = lineStarts(doc.source);
      const offset = offsetAt(doc.source, starts, position);
      const pragma = doc.pragma;
      if (pragma && offset >= pragma.from && offset <= pragma.to)
        return suite.vocabulary.names.map((name) => ({
          label: name,
          kind: 20,
          detail: suite.vocabulary.detail[name] ?? "",
        }));
      const line = (doc.source.split("\n")[position.line] ?? "").slice(0, position.character);
      if (/^\s*%\s*\w*$/.test(line))
        return [
          {
            label: "% fragment:",
            kind: 15,
            detail: `the ${suite.vocabulary.noun} of this cell: ${suite.vocabulary.names.join(", ")}`,
            insertText: "% fragment: ",
          },
        ];
      const items: CompletionItem[] = suite.tokens.map((t) => ({
        label: t.symbols[0] ?? t.title,
        kind: 24,
        detail: t.title,
        documentation: { kind: "markdown", value: t.meaning },
        filterText: t.symbols.join(" "),
      }));
      // The names the cell already uses, so that a long one is typed once.
      const seen = new Set<string>();
      for (const m of doc.body.matchAll(/[A-Za-z_][A-Za-z0-9_']*/g)) {
        const word = m[0];
        if (!seen.has(word) && !suite.tokens.some((t) => t.symbols.includes(word))) {
          seen.add(word);
          items.push({ label: word, kind: 6, detail: "in this cell" });
        }
      }
      return items;
    },
    produce: Object.fromEntries(
      config.outputs.map((output) => [
        output.id,
        async ({ document, emit }) => {
          const { doc, chosen } = named(document);
          // Run's other outputs (D56) leave the error and the prompt to `run`.
          const beside = output.id !== "run" && output.triggers.includes("run");
          if ("failure" in chosen)
            return {
              status: "error" as const,
              items: (beside ? diagnosticsOf : failureItems)(chosen.failure, doc),
            };
          const handler = suite.produce[output.id];
          if (!handler)
            return { status: "error" as const, items: [text(`no output ${output.id}`)] };
          if (doc.empty)
            return {
              status: "ok" as const,
              items: beside ? [] : [text("write a sequent, then run again")],
            };
          return handler({ doc, fragment: chosen.fragment, emit });
        },
      ]),
    ),
    action: async ({ document, action, args }) => {
      const { doc, chosen } = named(document);
      if ("failure" in chosen)
        return { status: "error" as const, items: failureItems(chosen.failure, doc) };
      if (!suite.action) return { status: "error" as const, items: [text("no actions")] };
      return suite.action({ args, action, fragment: chosen.fragment, doc });
    },
    release: (refs) => suite.release?.(refs),
    reset: () => suite.reset?.(),
  });
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;
world.starting(start());
