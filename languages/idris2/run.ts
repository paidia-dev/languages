/**
 * The worker of the Idris 2 package that serves the outputs:
 *
 *   run         compiles the module to Scheme, as Idris does by default, and runs its `main` in
 *               a worker of the program's own (./execute.ts); a module without one is only checked
 *   holes       what each hole of the module needs, and what it can use
 *   type        the type of the selected expression
 *   value       the selected expression, evaluated by the compiler
 *   javascript  the script that the compiler's other backend makes of the module
 *
 * The compiler (./compiler.ts) works before a call returns, so nothing of another playground's
 * document comes between a check and what is asked of it: each output does both at once, and
 * then waits only for the program. A check cannot be interrupted; the host's time limit restarts
 * this worker (the framework's docs/protocol.md §4.4).
 */
import type { InspectResult, Item, Range } from "@paidia/protocol";
import {
  type Diagnostic,
  type Produced,
  serve,
  type Server,
  type TextDocument,
} from "@paidia/worker";
import { withoutInput } from "../ended.ts";
import { ending } from "../show.ts";
import { Compiler, type Hole } from "./compiler.ts";
import {
  CODE,
  compileProblem,
  diagnosticsItem,
  expressionProblem,
  goalsOf,
  problem,
  shiftLines,
  tagOf,
  textItem,
} from "./convert.ts";
import { type Execute, loadExecute } from "./execute.ts";
import { bytesOf, loadParts, type Parts } from "./parts.ts";
import { withoutSupport } from "./script.ts";
import config from "./source.json" with { type: "json" };
import { compare, isOperator, moduleName, slice, touches, withoutComments } from "./text.ts";

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** The module, checked, as one output needs it. */
interface Checked {
  /** The document's line where the reader's code starts. */
  firstLine: number;
  text: string;
  /** Its name. */
  module: string;
  /** The compiler's words with the reader's line numbers. */
  words(text: string): string;
  /** The warnings, and the errors. */
  found: Diagnostic[];
  /** Whether one of the errors stops the outputs. */
  failed: boolean;
}

/**
 * A function without all its cases is marked, and Idris goes on: a call that has no case ends the
 * program. It goes on after any other error too, but then what comes of the module says little.
 */
const stops = ({ severity, message }: Diagnostic): boolean =>
  severity === 1 && !/^\S+ is not covering\./.test(message);

/** What runs a program, beside the parts it has in common with the compiler. */
interface Runner extends Parts {
  scheme: Promise<Uint8Array>;
  execute: Execute;
}

function start(compiler: Compiler, runner: Runner): Server {
  /** After it, everything about this document is to be asked before the next `await`. */
  const check = async ({ text, firstLine }: TextDocument): Promise<Checked> => {
    await compiler.ready();
    const module = moduleName(text);
    const words = (message: string) => shiftLines(message, module, firstLine);
    const found = compiler.check(text).map((d) => ({ ...d, message: words(d.message) }));
    return { text, firstLine, module, words, found, failed: found.some(stops) };
  };

  const refused = ({ found }: Checked): Produced => ({
    status: "error",
    items: [diagnosticsItem(found)],
  });

  /** Why the compiler makes no program of the module. */
  const uncompiled = ({ text, firstLine, module, words }: Checked, error: string): Produced => {
    const main = compiler.definition("main") ?? {
      start: { line: firstLine, character: 0 },
      end: { line: firstLine, character: 1 },
    };
    const found = compileProblem(text, module, error, main);
    return {
      status: "error",
      items: [diagnosticsItem([{ ...found, message: words(found.message) }])],
    };
  };

  /** What the REPL says of the selected expression, after `before`. */
  const evaluate = async (
    document: TextDocument,
    range: Range | undefined,
    before: string,
  ): Promise<Produced> => {
    const checked = await check(document);
    const text = range ? slice(document.text, range) : "";
    const code = withoutComments(text).trim();
    if (range === undefined || code === "")
      return { status: "ok", items: [textItem("Select an expression first.\n")] };
    if (checked.failed) return refused(checked);
    // A command of the REPL is no expression, also behind a comment.
    if (code.startsWith(":"))
      return {
        status: "error",
        items: [diagnosticsItem([problem("This is no expression.", range)])],
      };
    // Each line keeps its column, which the layout of `let` and `case` needs.
    const [first = "", ...rest] = text.split("\n");
    const lines = [" ".repeat(range.start.character) + first, ...rest];
    const answer = compiler.interpret(before + lines.join(`\n${" ".repeat(before.length)}`));
    if (!answer.ok)
      return {
        status: "error",
        items: [
          diagnosticsItem([expressionProblem(document.text, answer.text, range, before.length)]),
        ],
      };
    return { status: "ok", items: [codeItem("idris2", `${answer.text.trimEnd()}\n`)] };
  };

  const title = ({ name, range }: Hole, firstLine: number) =>
    range.start.line < firstLine
      ? `?${name} in the setup`
      : `?${name} at line ${range.start.line - firstLine + 1}`;

  return {
    name: "idris2",
    version: config.version,
    sideBySide: ["run", "holes", "type", "value", "javascript"],
    produce: {
      run: async (context) => {
        const { document, stdin = "", argv = [], emit, print, signal } = context;
        const { firstLine } = document;
        const checked = await check(document);
        if (checked.failed) return refused(checked);
        const holes = compiler.holes();
        const made = compiler.scheme();
        if (checked.found.length > 0) emit([diagnosticsItem(checked.found)]);
        if (made === "no main") {
          const lines = [
            `Checked ${checked.module}: ${holes.length === 0 ? "no holes" : plural(holes.length, "hole")}. It has no main to run.`,
            ...holes.map((hole) => `${title(hole, firstLine)} : ${hole.type}`),
          ];
          return { status: "ok", items: [textItem(`${lines.join("\n")}\n`)] };
        }
        if ("error" in made) return uncompiled(checked, made.error);

        const { execute, scheme, ...parts } = runner;
        const program = { ...parts, scheme: await scheme, text: made.program, stdin, argv };
        const { status, crash } = await execute(
          program,
          (stream, text) => {
            // A program that Stop ended may still have text under way.
            if (!signal.aborted) print(stream, text);
          },
          signal,
          withoutInput(context),
        );
        return {
          status,
          items: crash === undefined ? [] : [ending(`${checked.words(crash)}\n`)],
        };
      },

      holes: async ({ document, range }) => {
        const { firstLine } = document;
        const checked = await check(document);
        if (checked.failed) return refused(checked);
        const all = compiler.holes();
        if (all.length === 0)
          return {
            status: "ok",
            items: [textItem("No holes. Write ?name where a term is missing.\n")],
          };
        // The hole under the cursor, or else every hole.
        const here = range ? all.filter((hole) => touches(hole.range, range)) : [];
        const shown = here.length > 0 ? here : all;
        const { item, left } = goalsOf(shown, (hole) => title(hole, firstLine));
        return {
          status: "ok",
          items: [
            item,
            ...(left > 0 ? [textItem(`${left} more are left out.\n`)] : []),
            diagnosticsItem(
              shown.map((hole) => ({
                range: hole.range,
                severity: 3,
                source: "idris2",
                message: `?${hole.name} : ${hole.type}`,
              })),
            ),
          ],
        };
      },

      type: ({ document, range }) => {
        // A hole is asked by its name.
        const text = range ? slice(document.text, range) : "";
        const mark = text.length - text.trimStart().length;
        const name =
          range && text[mark] === "?" && !text.slice(0, mark).includes("\n")
            ? {
                ...range,
                start: { ...range.start, character: range.start.character + mark + 1 },
              }
            : range;
        return evaluate(document, name, ":t ");
      },

      value: ({ document, range }) => evaluate(document, range, ""),

      javascript: async ({ document }) => {
        const checked = await check(document);
        if (checked.failed) return refused(checked);
        const made = compiler.javascript();
        if (made === "no main")
          return {
            status: "ok",
            items: [textItem("The compiler makes a script of main, and this module has none.\n")],
          };
        if ("error" in made) return uncompiled(checked, made.error);
        const script = new TextDecoder().decode(made.program);
        return {
          status: "ok",
          items: [textItem(DIFFERENT), codeItem("javascript", withoutSupport(script))],
        };
      },
    },

    // A name in a hole's type: a name the hole can use with its type, or a name of a module with
    // its documentation.
    inspect: async ({ document, tag }): Promise<InspectResult | null> => {
      const asked = tagOf(tag);
      if (asked === undefined || (await check(document)).failed) return null;
      const { name } = asked;
      const hole = compiler.holes().find((hole) => compare(hole.range.start, asked.at) === 0);
      const premise = hole?.premises.find((premise) => premise.name === name);
      if (premise) return { contents: `\`\`\`idris\n${name} : ${premise.type}\n\`\`\`` };
      const answer = compiler.interpret(`:doc ${isOperator(name) ? `(${name})` : name}`);
      if (!answer.ok || answer.text === "") return null;
      const definition = compiler.definition(name);
      return {
        contents: `\`\`\`\`idris\n${answer.text.trimEnd()}\n\`\`\`\``,
        ...(definition && { definition }),
      };
    },
  };
}

const DIFFERENT =
  "Idris's JavaScript backend writes this. A run uses its default backend, Chez Scheme, and the two can print different results: in JavaScript an Int has 32 bits, and a character beyond U+FFFF counts as two.\n";

const codeItem = (language: string, text: string): Item => ({
  kind: CODE,
  data: { language, text },
});

importScripts("chez.js");
const parts = loadParts();
const scheme = bytesOf("scheme.boot");
const textOf = (name: string) => fetch(name).then((r) => r.text());
serve(
  Promise.all([
    Compiler.load(parts),
    parts,
    Promise.all(["chez.js", "program.js"].map(textOf)).then(loadExecute),
  ]).then(([compiler, shared, execute]) => start(compiler, { ...shared, scheme, execute })),
);
