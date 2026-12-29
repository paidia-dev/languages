/**
 * The run worker of the Forth package: serves two outputs with Gforth (engine.ts).
 *
 * - `run`: what the program prints is text, sent as it comes; the stack it
 *   leaves is shown as one, the top first, and so are its floats, which have
 *   a stack of their own. An error ends the run with Gforth's reason, the
 *   program's line, the calls that led there and a diagnostic at the word:
 *   Forth empties its stacks then. `KEY` and `ACCEPT` read the reader's input.
 * - `steps` runs the program again, and shows the stacks after each word (steps.ts).
 *
 * Nothing can interrupt a word from outside, so a loop that never ends is the
 * host's timeout, which restarts this worker (the framework's
 * docs/protocol.md §4.4). Each run has a new instance, and awaits nothing once
 * it has one, so two playgrounds that share the worker never meet. The first
 * program that reads a file of source text has `library.json` fetched.
 */
import { STATE_KIND } from "@paidia/protocol";
import { type ProduceContext, serve, type Server } from "@paidia/worker";
import { withoutInput } from "../ended.ts";
import { printed } from "../show.ts";
import { type Failure, type Gforth, includes, interpret, type Moment } from "./engine.ts";
import { left, Steps } from "./steps.ts";

/** The places of a stack that a program left which are shown. */
const SHOWN = 200;
/** The calls an error shows. */
const CALLS = 8;

/** A line, from 0, as the reader counts: the first `firstLine` ones are the page's own. */
const lineName = (line: number, firstLine: number) =>
  line < firstLine ? `line ${line + 1} of the setup` : `line ${line - firstLine + 1}`;

function explain({ message, at, calls }: Failure, firstLine: number): string {
  const shown = calls
    .slice(0, CALLS)
    .map((call) => `  ${lineName(call.line, firstLine)}, at ${call.word}`);
  if (calls.length > CALLS) shown.push(`  and ${calls.length - CALLS} more`);
  return [at ? `${lineName(at.line, firstLine)}: ${message}` : message, ...shown, ""].join("\n");
}

async function start(): Promise<Server> {
  const [module, image] = await Promise.all([
    fetch("gforth.wasm")
      .then((r) => r.arrayBuffer())
      .then((bytes) => WebAssembly.compile(bytes)),
    fetch("gforth.fi").then((r) => r.arrayBuffer()),
  ]);
  const gforth: Gforth = { module, image: new Uint8Array(image) };
  let library: Record<string, string> | undefined;
  const readLibrary = async () => {
    const answer = await fetch("library.json");
    if (!answer.ok) throw new Error("Gforth's library files did not load. Run the program again.");
    library = (await answer.json()) as Record<string, string>;
  };

  /** Runs a program. `print` takes what it and Gforth say, `watch` each step. */
  async function execute(
    context: ProduceContext,
    print: (stream: "stdout" | "stderr", text: string) => void,
    watch?: (moment: Moment) => boolean,
  ) {
    const { document, stdin } = context;
    const { text, firstLine } = document;
    if (includes(text) && !library) await readLibrary();
    let last = "\n";
    const out = (stream: "stdout" | "stderr", said: string) => {
      last = said;
      print(stream, said);
    };
    const onNewLine = () => (last.endsWith("\n") ? "" : "\n");
    /** Warnings, and what `~~` shows. Gforth starts such a line with a line's end. */
    let notes = "";
    const sayNotes = (length = notes.length) => {
      const said = notes
        .slice(0, length)
        .replace(/^\n(?=\S+:\d+:\d+:)/, "")
        // Where Gforth itself defined a word that the program defines again.
        .replace(/^(?!main\.fs:)\S+:\d+:\d+: warning: original location\n?/gm, "")
        .replace(
          /^main\.fs:(\d+):\d+: ?/gm,
          (_, line: string) => `${lineName(Number(line) - 1, firstLine)}: `,
        );
      notes = notes.slice(length);
      if (said) out("stderr", `${onNewLine()}${said}${said.endsWith("\n") ? "" : "\n"}`);
    };
    const write = (stream: 1 | 2, said: string) => {
      if (stream === 2) {
        notes += said;
        // Its whole lines at once: the program may never print again.
        const end = notes.lastIndexOf("\n") + 1;
        if (end > 1) sayNotes(end);
        return;
      }
      sayNotes();
      out("stdout", said);
    };
    const files = library ? { library } : {};
    const outcome = interpret(
      { ...gforth, ...files },
      text,
      stdin ?? "",
      write,
      withoutInput(context),
      watch,
    );
    sayNotes();
    return { ...outcome, onNewLine };
  }

  return {
    name: "forth",
    produce: {
      run: async (context) => {
        const { document, print } = context;
        const { failure, stack, floats, onNewLine } = await execute(context, print);
        if (!failure) {
          const groups = left(stack, floats, SHOWN);
          const items = groups.length > 0 ? [{ kind: STATE_KIND, data: { groups } }] : [];
          return { status: "ok", items };
        }
        print("stderr", `${onNewLine()}${explain(failure, document.firstLine)}`);
        const { message, at } = failure;
        if (!at) return { status: "error" };
        const range = {
          start: { line: at.line, character: at.from },
          end: { line: at.line, character: at.to },
        };
        return {
          status: "error",
          items: [
            {
              kind: "application/vnd.playground.diagnostics+json",
              data: [{ range, severity: 1, source: "gforth", message }],
            },
          ],
        };
      },

      steps: async (context) => {
        const { document, host } = context;
        const steps = new Steps(document);
        const { failure } = await execute(
          context,
          (stream, text) => steps.print(stream, text),
          (moment) => {
            steps.at(moment);
            return !steps.isFull;
          },
        );
        const said = failure ? [printed(explain(failure, document.firstLine))] : [];
        const items = steps.items(said, failure !== undefined, host.kinds);
        return { status: failure ? "error" : "ok", items };
      },
    },
  };
}

serve(start());
