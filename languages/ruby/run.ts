/**
 * The run worker of the Ruby package: serves `run`, `types`, `bytecode` and `tree`.
 *
 * `run` executes the program as `ruby main.rb …`, in a fresh Ruby with a fresh file system each
 * time, and streams what it prints as `text/x-ansi`. An uncaught exception ends it with Ruby's own
 * message on stderr, status `error`, and a diagnostic at its place. The reader's input text is the
 * standard input (`gets`, `ARGF`, `$stdin`), their arguments are `ARGV`. `require` finds the
 * libraries a site added (./site.ts) beside Ruby's own.
 *
 * The other three do not run the program: a second Ruby, started at the first of them, stays and
 * answers (./server.rb).
 *
 * Nothing can interrupt Ruby from outside, so a program that never ends is the host's timeout,
 * which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import { Directory, type Inode } from "@bjorn3/browser_wasi_shim";
import type { Item, OutputDecl } from "@paidia/protocol";
import { type Diagnostic, serve } from "@paidia/worker";
import { addFiles, type Bundle, readFile, runProgram, Trap } from "./engine.ts";
import HIDDEN from "./hidden.rb?raw";
import { countFrom, instructionLines, refused, stopped, uncaught } from "./messages.ts";
import RUN from "./run.rb?raw";
import SERVER from "./server.rb?raw";
import { type Server, startServer } from "./server.ts";
import { loadSite } from "./site.ts";

interface Config {
  outputs: OutputDecl[];
  version: string;
}

type Stream = "stdout" | "stderr";

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

/** What `types` shows for a program without them. */
const NO_TYPES = "# The program defines no class, module, method or constant.\n";

/** How many writes of a run are sent one by one; `puts` makes two of a line. */
const EAGER = 100;

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

const json = <T>(path: string) => fetch(path).then((r) => r.json() as Promise<T>);

async function start() {
  const [config, bytes, bundle, site] = await Promise.all([
    json<Config>("config.json"),
    fetch("ruby.wasm").then((r) => r.arrayBuffer()),
    json<Bundle>("ruby-lib.json"),
    loadSite(),
  ]);
  const module = await WebAssembly.compile(bytes);

  let stays: Server | undefined;
  /** The Ruby that stays. */
  const server = () => {
    stays ??= startServer({
      module,
      script: SERVER,
      library: bundle,
      site,
      types: async () => [await json<Bundle>("ruby-types.json")],
    });
    return stays;
  };
  const syntaxErrors = (text: string) =>
    (server().call("diagnose", text) as Diagnostic[]).filter((d) => d.severity === 1);
  /** Asks the server; for a text with a syntax error, answers with its diagnostics. */
  const ask = async (text: string, produce: (server: Server) => Item[] | Promise<Item[]>) => {
    const errors = syntaxErrors(text);
    if (errors.length > 0)
      return { status: "error" as const, items: [{ kind: DIAGNOSTICS, data: errors }] };
    return { status: "ok" as const, items: await produce(server()) };
  };

  serve({
    name: "ruby",
    version: config.version,
    outputs: config.outputs,
    produce: {
      run: ({ document, context, emit, stdin, argv, firstLine }) => {
        // Code the page's author put before the reader's, hidden or not: it runs first, in the same
        // scope (./hidden.rb), and Ruby counts the program's lines from its own first.
        const lines = document.text.split("\n");
        const program = lines.slice(firstLine).join("\n");
        const before = context
          .filter((c) => c.role === "prelude" || c.role === "setup")
          .map((c) => c.text)
          .concat(firstLine > 0 ? lines.slice(0, firstLine).join("\n") : [])
          .join("\n");

        // Built anew, library and all: whatever a program writes ends with its run.
        const root = new Map<string, Inode>();
        addFiles(root, bundle);
        addFiles(root, site.files);
        root.set("tmp", new Directory(new Map()));
        addFiles(root, {
          "main.rb": program,
          "playground/run.rb": RUN,
          "playground/hidden.rb": HIDDEN,
          "playground/hidden": before,
          ...(site.there === "" ? {} : { "playground/there": site.there }),
        });

        const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
        let pending: { stream: Stream; text: string } | undefined;
        let printed = "";
        // The first writes are sent at once, so that a program that then never ends shows them. After
        // those, output is sent at most every 40 ms and when the program sleeps: what such a program
        // wrote last, within 40 ms of the write before, is lost.
        let writes = 0;
        let flushed = Number.NEGATIVE_INFINITY;
        const flush = () => {
          if (pending === undefined) return;
          const item: Item = { kind: "text/x-ansi", data: pending };
          pending = undefined;
          flushed = performance.now();
          emit([item]);
        };
        const write = (stream: Stream, text: string) => {
          if (text === "") return;
          if (stream === "stderr") printed = (printed + text).slice(-20_000);
          if (pending !== undefined && pending.stream !== stream) flush();
          pending = { stream, text: (pending?.text ?? "") + text };
          if (++writes <= EAGER || performance.now() - flushed > 40) flush();
        };

        let code: number;
        try {
          code = runProgram(
            module,
            root,
            [
              "--disable=gems",
              ...site.options,
              "-r/playground/run.rb",
              before.trim() === "" ? "main.rb" : "/playground/hidden.rb",
              ...(argv ?? []),
            ],
            stdin ?? "",
            {
              write: (stream, chunk) =>
                write(stream, decoders[stream].decode(chunk, { stream: true })),
              idle: flush,
            },
          );
        } catch (error) {
          if (!(error instanceof Trap)) throw error;
          write("stderr", stopped(printed, error.deep));
          code = 1;
        }
        for (const stream of ["stdout", "stderr"] as const)
          write(stream, decoders[stream].decode());
        flush();
        if (code === 0) return "ok";

        const report = readFile(root, "playground/error");
        const located = report === undefined ? undefined : uncaught(report, program);
        const found: Diagnostic[] = located ? [{ ...located, severity: 1, source: "ruby" }] : [];
        // The line in the document of a line of the program; negative for one of the code before.
        let first = firstLine;
        if (report === undefined && refused(printed)) {
          // With the code before it: a name that is a variable there can change how a line reads.
          first -= before.split("\n").length;
          found.push(...syntaxErrors(`${before}\n${program}`));
        }
        const data = found
          .map(({ range: { start, end }, ...rest }) => ({
            range: {
              start: { ...start, line: start.line + first },
              end: { ...end, line: end.line + first },
            },
            ...rest,
          }))
          .filter((d) => d.range.start.line >= firstLine);
        return { status: "error", items: data.length > 0 ? [{ kind: DIAGNOSTICS, data }] : [] };
      },

      types: ({ document, step }) =>
        ask(document.text, async (ruby) => {
          if (!ruby.ready()) step("loading the types");
          const text = (await ruby.typed("types", document.text)) as string;
          const data = { language: "ruby", text: text.trim() === "" ? NO_TYPES : text };
          return [{ kind: "application/vnd.playground.code+json", data }];
        }),

      bytecode: ({ document, firstLine }) =>
        ask(document.text, (ruby) => {
          const listing = ruby.call("bytecode", document.text) as string;
          const text = countFrom(listing, firstLine);
          const lines = text.split("\n");
          const source = document.text.split("\n");
          const whole = (all: string[], line: number) => ({
            start: { line, character: 0 },
            end: { line, character: (all[line] ?? "").length },
          });
          const mappings = instructionLines(listing).map((i) => ({
            from: whole(lines, i.line),
            to: whole(source, i.source),
          }));
          return [
            {
              kind: "application/vnd.playground.code+json",
              data: { language: "text", text, mappings },
            },
          ];
        }),

      tree: ({ document }) =>
        ask(document.text, (ruby) => [
          {
            kind: "application/vnd.playground.tree+json",
            data: ruby.call("tree", document.text),
          },
        ]),
    },
  });
}

world.starting(start());
