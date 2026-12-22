/**
 * The language worker of the SQL package: SQLite's own parser (its own
 * WebAssembly build, loaded from the package's files) answers for the
 * editor. Diagnostics are the errors SQLite gives when it prepares each
 * statement, at the token it names; hover and completion come from the schema
 * the script's CREATE statements build and its ATTACHed databases have (analysis.ts, context.ts).
 * Nothing is run: only the schema statements reach the scratch database. A classic worker (a module worker made from a
 * blob: URL does not start in Chromium inside the frame's opaque origin).
 */
import {
  type CompletionItem,
  type Diagnostic,
  type Document,
  type Position,
  serve,
} from "@paidia/worker";
import { type Analysis, analyze } from "./analysis.ts";
import { complete, hover } from "./context.ts";
import { type Databases, loadDatabases } from "./databases.ts";
import { load, type Sqlite } from "./engine.ts";
import { lineStarts, offsetAt, rangeAt } from "./text.ts";

function start(sqlite: Sqlite, databases: Databases) {
  // The latest analysis of each document: diagnostics, hover and completion
  // of one version share it.
  const analyses = new Map<string, Analysis>();
  const analysis = (document: Document): Analysis => {
    const known = analyses.get(document.uri);
    if (known && known.text === document.text) return known;
    const fresh = analyze(sqlite, document.text, databases);
    analyses.delete(document.uri);
    analyses.set(document.uri, fresh);
    if (analyses.size > 8) analyses.delete(analyses.keys().next().value ?? "");
    return fresh;
  };
  const offset = (document: Document, position: Position) =>
    offsetAt(document.text, lineStarts(document.text), position);

  serve({
    name: "sqlite",
    capabilities: { completionProvider: { triggerCharacters: ["."] } },
    diagnose: (document): Diagnostic[] => {
      const starts = lineStarts(document.text);
      return analysis(document).problems.map((p) => ({
        range: rangeAt(starts, p.start, p.end),
        severity: 1,
        source: "sqlite",
        message: p.message,
      }));
    },
    hover: (document, position) => hover(analysis(document), offset(document, position)),
    completion: (document, position): CompletionItem[] =>
      complete(analysis(document), offset(document, position), [...databases.keys()]),
  });
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;
world.starting(Promise.all([load(), loadDatabases()]).then((loaded) => start(...loaded)));
