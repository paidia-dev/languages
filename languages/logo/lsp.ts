/**
 * The language worker of the Logo package. Errors as you type come from jslogo reading the text
 * and running nothing of it (check.ts), hover and completion from its language guide and the
 * program's own procedures, and definitions from their TO.
 *
 * The run worker is a separate one (run.ts), so that a program that never ends restarts the
 * runner and not the editor.
 */
import { type Diagnostic, type Position, serve } from "@paidia/worker";
import { check } from "./check.ts";
import { completion, hover, procedures } from "./docs.ts";
import { Drawing } from "./drawing.ts";
import type { Reference } from "./guide.ts";
import { loadLogo, type Stream } from "./interpreter.ts";
import { diagnostic, offsetOf, position, rangeOf } from "./places.ts";
import { tokenAt } from "./tokens.ts";

declare const __LOGO_VERSION__: string;

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

async function start(reference: Reference) {
  const { LogoInterpreter, CanvasTurtle } = loadLogo(() => {});
  const silent: Stream = {
    read: async () => "",
    write: () => {},
    clear: () => {},
    color: "",
    textsize: 0,
    font: "",
  };
  /** A fresh interpreter, whose turtle draws nothing that is kept. */
  const interpreter = () => {
    const canvas = new Drawing(1, 1, false);
    return new LogoInterpreter(new CanvasTurtle(canvas, canvas, 1, 1), silent);
  };
  const names = interpreter().routines.keys();

  const texts = new Map<string, string>();
  const definition = (params: unknown) => {
    const { textDocument, position: at } = params as {
      textDocument: { uri: string };
      position: Position;
    };
    const text = texts.get(textDocument.uri) ?? "";
    const word = tokenAt(text, offsetOf(text, at))?.text.toLowerCase();
    const own = word === undefined ? undefined : procedures(text).get(word);
    return own ? { uri: textDocument.uri, range: rangeOf(text, own.name) } : null;
  };

  serve({
    name: "logo",
    version: __LOGO_VERSION__,
    capabilities: {
      completionProvider: { triggerCharacters: [":"] },
      definitionProvider: true,
    },
    diagnose: async (document): Promise<Diagnostic[]> => {
      texts.set(document.uri, document.text);
      const found = await check(interpreter(), document.text);
      return found.map((failure) => diagnostic(failure, document.text));
    },
    hover: ({ text }, at) => {
      const word = tokenAt(text, offsetOf(text, at));
      return word ? hover(word.text, text, reference) : null;
    },
    completion: ({ text }, at) => {
      const end = offsetOf(text, at);
      const typed = /[^\s[\](){}+\-*/%^=<>;"]*$/.exec(text.slice(0, end))?.[0].length ?? 0;
      return completion(text, names, reference, { start: position(text, end - typed), end: at });
    },
    requests: { "textDocument/definition": definition },
  });
}

world.starting(
  fetch("reference.json")
    .then((r) => r.json() as Promise<Reference>)
    .then(start),
);
