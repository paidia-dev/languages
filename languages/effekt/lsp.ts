/**
 * The language-server worker of the Effekt package: diagnostics, hover and
 * completion from Effekt's own compiler (the Scala.js build, ./engine.ts), in
 * a classic worker (a module worker made from a blob: URL does not start in
 * Chromium inside the frame's opaque origin). It loads the compiler first,
 * and the messages that arrive meanwhile wait for its listener
 * (the framework's docs/protocol.md §3.1). It runs nothing it compiles.
 *
 * What the compiler offers is `typecheck` (the diagnostics of a file) and
 * `infoAt` (the symbol at a position: its kind, its declaration with its
 * type, its doc comment). A check blocks the worker, takes ~1.3 s the first
 * time (the compiler checks the standard library and keeps it), then tens of
 * milliseconds, and more where overloads abound. So a change waits 300 ms for
 * the next, and a check always takes the newest text.
 *
 * A diagnostic's text carries the compiler's notes and help ("Did you mean
 * count?"), its source the phase that reported it (`effekt [namer]`). Hover
 * gives types also in a program with type errors; after a parse or name error
 * the compiler keeps none, and hover shows the declaration of the name as
 * written in the document or in a module it imports, and says so. A definition is
 * that of the document's declarations of the name. Completion is lexical
 * (./declarations.ts), because the compiler's JavaScript build exports none.
 */
import type { Diagnostic } from "@paidia/protocol";
import { serve, type Server } from "@paidia/worker";
import { placeOf } from "../own-names.ts";
import {
  complete,
  definitionsOf,
  type Declaration,
  declarations,
  markdown,
  imports,
  KEYWORDS,
  ownDeclarations,
  type Position,
  PRELUDE,
  wordAt,
} from "./declarations.ts";
import { messageOf, type Engine, load, MAIN, ORIGIN, reported, writeMain } from "./engine.ts";

const DEBOUNCE_MS = 300;

function start(engine: Engine): Server {
  const { compiler } = engine;

  /** The last text the compiler checked, whose state `infoAt` reads. */
  let checked: { text: string; diagnostics: Diagnostic[]; ok: boolean } | null = null;
  const check = (text: string) => {
    if (checked?.text === text) return checked;
    writeMain(compiler, text);
    let diagnostics: Diagnostic[];
    try {
      diagnostics = Array.from(compiler.typecheck(MAIN), reported);
    } catch (error) {
      diagnostics = [
        {
          range: { start: ORIGIN, end: ORIGIN },
          severity: 1,
          source: "effekt",
          message: `compiler error: ${messageOf(error)}`,
        },
      ];
    }
    checked = { text, diagnostics, ok: !diagnostics.some((d) => d.severity === 1) };
    return checked;
  };

  /** What the compiler says of the symbol at a position of the text it checked last. */
  const info = (position: Position): string | null => {
    try {
      return compiler.infoAt(MAIN, position);
    } catch {
      return null;
    }
  };

  // The first typecheck is the slow one (the compiler's JIT and its library): do it before the
  // first document, so a page's first diagnostics are not later than the host's session waits.
  check("def main() = ()\n");
  checked = null;

  const modules = new Map<string, Declaration[]>();
  /** The declarations of the module an `import` names; the compiler looks in common/, js/ and the root. */
  const moduleDeclarations = (name: string): Declaration[] => {
    let found = modules.get(name);
    if (!found) {
      found = [];
      for (const dir of ["common/", "js/", ""]) {
        let text: string;
        try {
          text = compiler.readFile(`${dir}${name}.effekt`);
        } catch {
          continue;
        }
        found = declarations(text, name);
        break;
      }
      modules.set(name, found);
    }
    return found;
  };
  /** Every declaration the document may name: its own, its imports', the prelude's. */
  const visible = (text: string): Declaration[] => [
    ...ownDeclarations(text),
    ...[...new Set([...imports(text), ...PRELUDE])].flatMap(moduleDeclarations),
  ];

  const paths = [...new Set([...engine.modules, ...engine.stdlib])].sort();

  /** The newest version of each document seen by `diagnose`, to drop a check a later change supersedes. */
  const newest = new Map<string, number>();

  return {
    name: "effekt",
    version: engine.version,
    diagnose: async (document) => {
      newest.set(document.uri, document.version);
      await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS));
      if (newest.get(document.uri) !== document.version) return [];
      return check(document.text).diagnostics;
    },
    requests: {
      "textDocument/definition": ({ position }, _, document) => {
        check(document.text);
        const name = wordAt(document.text, position)?.word;
        // A parameter may have the name of a declaration, whose place is not its own.
        const isParameter = /\bparameter\b/i.test(info(position)?.split("\n", 1)[0] ?? "");
        if (isParameter) return null;
        const found = name === undefined ? [] : definitionsOf(document.text, name);
        return found.map((d) => placeOf(document, d.line, d.name));
      },
    },
    hover: (document, position) => {
      const state = check(document.text);
      const word = wordAt(document.text, position);
      let value = info(position);
      if (!value && !state.ok && word && !KEYWORDS.includes(word.word)) {
        const matches = visible(document.text).filter((d) => d.name === word.word);
        const first = matches[0];
        if (first)
          value = `${markdown(first, matches.length - 1)}\n\n_As declared: the program does not type-check, so its types are not known here._`;
      }
      return value ? value.trim() : null;
    },
    completion: (document, position) =>
      complete(document.text, position, visible(document.text), paths),
    capabilities: { completionProvider: { triggerCharacters: ["."] } },
  };
}

serve(load().then(start));
