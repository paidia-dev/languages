/**
 * The run worker of the Ruby package: serves `run`, `check`, `types`, `bytecode` and `tree`.
 *
 * `run` executes the program as `ruby main.rb …`, in a fresh Ruby with a fresh file system each
 * time, and streams what it prints as `text/x-ansi`. An uncaught exception ends it with Ruby's own
 * message on stderr, status `error`, and a diagnostic at its place. The reader's input text is the
 * standard input (`gets`, `ARGF`, `$stdin`), their arguments are `ARGV`. `require` finds the
 * libraries a site added (./site.ts) beside Ruby's own.
 *
 * `check` runs the page's tests with Minitest in such a Ruby (./check.rb, docs/plan.md L67). A test that
 * ends Ruby has failed, and the ones after it run in another.
 *
 * The other three do not run the program: a second Ruby, started at the first of them, stays and
 * answers (./server.rb).
 *
 * Nothing can interrupt Ruby from outside, so a program that never ends is the host's timeout,
 * which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import { Directory, type Inode } from "@bjorn3/browser_wasi_shim";
import type { Item, OutputDecl } from "@paidia/protocol";
import { type Diagnostic, type ProduceContext, serve } from "@paidia/worker";
import { Checks, Report, testsOf } from "../checks.ts";
import CHECK from "./check.rb?raw";
import { addFiles, type Bundle, readFile, runProgram, ToldFile, Trap } from "./engine.ts";
import HIDDEN from "./hidden.rb?raw";
import {
  countFrom,
  instructionLines,
  type Located,
  refused,
  stopped,
  uncaught,
} from "./messages.ts";
import PLACE from "./place.rb?raw";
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

  /**
   * The document as Ruby gets it: the reader's program, and the code that the page's author put before it,
   * hidden or not. That runs first, in the same scope (./hidden.rb), and Ruby counts the program's lines from
   * its own first.
   */
  const parts = ({ document, context, firstLine }: ProduceContext) => {
    const lines = document.text.split("\n");
    const before = context
      .filter((c) => c.role === "prelude" || c.role === "setup")
      .map((c) => c.text)
      .concat(firstLine > 0 ? lines.slice(0, firstLine).join("\n") : [])
      .join("\n");
    return { program: lines.slice(firstLine).join("\n"), before };
  };
  type Parts = ReturnType<typeof parts>;

  /** A file system built anew, library and all: whatever a program writes ends with its run. */
  const files = ({ program, before }: Parts) => {
    const root = new Map<string, Inode>();
    addFiles(root, bundle);
    addFiles(root, site.files);
    root.set("tmp", new Directory(new Map()));
    addFiles(root, {
      "main.rb": program,
      "playground/run.rb": RUN,
      "playground/place.rb": PLACE,
      "playground/hidden.rb": HIDDEN,
      "playground/hidden": before,
      ...(site.there === "" ? {} : { "playground/there": site.there }),
    });
    return root;
  };
  const OPTIONS = ["--disable=gems", ...site.options, "-r/playground/run.rb"];

  /** Diagnostics at places of the program, as an item of the output, in the document's lines. */
  const marked = (found: Omit<Diagnostic, "severity" | "source">[], firstLine: number): Item[] => {
    const data = found
      .map(({ range: { start, end }, ...rest }) => ({
        ...rest,
        severity: 1,
        source: "ruby",
        range: {
          start: { ...start, line: start.line + firstLine },
          end: { ...end, line: end.line + firstLine },
        },
      }))
      .filter((d) => d.range.start.line >= firstLine);
    return data.length > 0 ? [{ kind: DIAGNOSTICS, data }] : [];
  };
  /** Where a program ended with an error of its own: what Ruby `printed`, and the file system it left. */
  const located = (root: Map<string, Inode>, printed: string, { program, before }: Parts) => {
    const report = readFile(root, "playground/error");
    if (report !== undefined) return [uncaught(report, program)].filter((d) => d !== undefined);
    if (!refused(printed)) return [];
    // With the code before it: a name that is a variable there can change how a line reads.
    const lines = before.split("\n").length;
    return syntaxErrors(`${before}\n${program}`).map(({ range: { start, end }, ...rest }) => ({
      ...rest,
      range: {
        start: { ...start, line: start.line - lines },
        end: { ...end, line: end.line - lines },
      },
    }));
  };

  serve({
    name: "ruby",
    version: config.version,
    outputs: config.outputs,
    inTurn: ["run", "check"],
    produce: {
      run: (context) => {
        const { emit, stdin, argv, firstLine } = context;
        const text = parts(context);
        const root = files(text);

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
              ...OPTIONS,
              text.before.trim() === "" ? "main.rb" : "/playground/hidden.rb",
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

        return { status: "error", items: marked(located(root, printed, text), firstLine) };
      },

      check: (context) => {
        const tests = testsOf(context.context);
        if (tests === undefined) return "ok";
        const { firstLine } = context;
        const text = parts(context);
        const checks = new Checks(context);
        const places = new Map<string, Located>();
        const report = new Report(checks, (message, at) => {
          const place = uncaught(at, text.program);
          if (place) places.set(at, place);
          return message;
        });
        while (!report.ended) {
          const first = report.begun;
          const root = files(text);
          addFiles(root, { "playground/check.rb": CHECK, "playground/tests.rb": tests });
          const told = new ToldFile((said) => report.write(said));
          (root.get("playground") as Directory).contents.set("report", told);
          let printed = "";
          const decoder = new TextDecoder();
          let why: string;
          try {
            const code = runProgram(
              module,
              root,
              [...OPTIONS, "/playground/check.rb", `${first}`],
              "",
              {
                // What the program prints is not shown (docs/plan.md L67).
                write: (stream, chunk) => {
                  if (stream === "stderr")
                    printed = (printed + decoder.decode(chunk, { stream: true })).slice(-20_000);
                },
              },
            );
            why = `the program ended here: exit(${code})`;
          } catch (error) {
            if (!(error instanceof Trap)) throw error;
            why = stopped("", error.deep).replace(/^main\.rb: |\n$/g, "");
          }
          if (report.stop(why) || report.ended || report.begun > first) continue;
          // It never came to a test.
          const broken = readFile(root, "playground/broken");
          const own = broken === undefined ? marked(located(root, printed, text), firstLine) : [];
          if (own.length > 0) return { status: "error", items: own };
          const last = printed.trim() === "" ? why : printed.trim();
          checks.add({ name: "tests.rb", ok: false, message: broken ?? last });
          return "error";
        }
        return { status: checks.close("tests.rb"), items: marked([...places.values()], firstLine) };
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
