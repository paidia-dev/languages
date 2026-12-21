/**
 * The run worker of the jq package: serves `run` with jq's own command
 * (engine.ts). The document is the filter, the reader's input is what jq
 * reads, and the reader's arguments are the command's: `-r`, `-s`,
 * `--arg name value`. The results are text, coloured as jq colours them on a
 * terminal, and sent as they come.
 *
 * With no input there is nothing to run the filter on, and jq would print
 * nothing. A filter that holds its data, or needs none, should still run, so
 * the input is then `null`; a note says so where no other result came of it.
 *
 * Nothing can interrupt jq from outside, so a filter that never ends is the
 * host's timeout, which restarts this worker (the framework's
 * docs/protocol.md §4.4).
 */
import { type Item, type OutputDecl, parseAnsi } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { printer } from "../print.ts";
import { run } from "./engine.ts";
import { asArgument, countLines, readMessages } from "./messages.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** The options that say themselves what to do with the input: `-n`, `-s`, `-R`, also in `-rn`. */
const READING = /^(?:--(?:null-input|slurp|raw-input)|-[A-Za-z]*[nsR][A-Za-z]*)$/;
/** How many arguments after an option are its own. */
const TAKES: Record<string, number> = {
  "--arg": 2,
  "--argjson": 2,
  "--slurpfile": 2,
  "--rawfile": 2,
  "--indent": 1,
  "--library-path": 1,
  "-L": 1,
};
const NOTE = "There was no input, so the filter ran on null.\n";

/** jq's exit status for a file it cannot read. */
const NO_FILE = 2;

function saysHowToRead(argv: string[]): boolean {
  for (let i = 0; i < argv.length; i += 1 + (TAKES[argv[i] ?? ""] ?? 0)) {
    if (argv[i] === "--") return false;
    if (READING.test(argv[i] ?? "")) return true;
  }
  return false;
}

/** Whether the printed text, without its colours, is that word some times over, or empty. */
const nothingBut = (word: string, printed: string) =>
  parseAnsi(printed)
    .map((part) => part.text)
    .join("")
    .replaceAll(word, "")
    .trim() === "";

const text = (stream: string, value: string): Item => ({
  kind: "text/x-ansi",
  data: { stream, text: value },
});

async function start(outputs: OutputDecl[]) {
  const module = await WebAssembly.compile(await fetch("jq.wasm").then((r) => r.arrayBuffer()));
  serve({
    name: "jq",
    outputs,
    produce: {
      run: ({ document, firstLine, stdin = "", argv = [], emit }) => {
        const filter = document.text;
        const onNull = stdin.trim() === "" && !saysHowToRead(argv);
        const { print, flush } = printer(emit);
        let printed = "";
        let silent = true;
        const { status, messages } = run(
          module,
          [
            "--color-output",
            "--unbuffered",
            // Modules would come from here; there are no files, nor a home to look in.
            "-L/",
            asArgument(filter).argument,
            ...argv,
          ],
          onNull ? "null" : stdin,
          (stream, value) => {
            if (stream === 2) silent = false;
            // Enough of it to tell whether there was more than null.
            else if (printed.length < 100) printed += value;
            print(stream === 2 ? "stderr" : "stdout", value);
          },
        );
        const problems = messages.map((message) => `${message}\n`).join("");
        if (problems) print("stderr", countLines(problems, firstLine));
        flush();

        const items: Item[] = [];
        if (problems)
          items.push({
            kind: "application/vnd.playground.diagnostics+json",
            data: readMessages(problems, filter).map(({ message, range }) => ({
              range,
              severity: 1,
              source: "jq",
              message,
            })),
          });
        else if (onNull && status !== NO_FILE && nothingBut("null", printed))
          items.push(text("stderr", NOTE));
        if (status !== 0 && silent && !problems)
          items.push(text("stderr", `jq ended with exit status ${status}.\n`));
        return { status: status === 0 ? "ok" : "error", items };
      },
    },
  });
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<{ outputs: OutputDecl[] }>)
    .then(({ outputs }) => start(outputs)),
);
