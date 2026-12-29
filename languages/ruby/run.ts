/**
 * The run worker of the Ruby package: serves `run`, `steps`, `check`, `types`, `bytecode` and `tree`.
 *
 * `run` executes the program as `ruby main.rb …`, in a fresh Ruby with a fresh file system each
 * time, and streams what it prints as `text/x-ansi`. An uncaught exception ends it with Ruby's own
 * message on stderr, status `error`, and a diagnostic at its place; an exit status that nothing
 * explains is told in a sentence (../ended.ts). The reader's input text is the
 * standard input (`gets`, `ARGF`, `$stdin`), their arguments are `ARGV`. A program without input text
 * asks the reader for each line, if the browser can suspend it (JSPI). `require` finds the
 * libraries a site added (./site.ts) beside Ruby's own.
 *
 * `steps` runs the program again, on what the reader typed for the last run, and shows what is in its
 * variables after each statement (./steps.rb).
 *
 * `check` runs the page's tests with Minitest in such a Ruby (./check.rb, docs/plan.md L67). A test that
 * ends Ruby has failed, and the ones after it run in another.
 *
 * The other three do not run the program: a second Ruby, started at the first of them or by `steps`, stays
 * and answers (./server.rb).
 *
 * Nothing can interrupt Ruby from outside, so a program that never ends is the host's timeout,
 * which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { Item, Range } from "@paidia/protocol";
import { type Diagnostic, type ProduceContext, serve, type Server } from "@paidia/worker";
import { Checks, Report } from "../checks.ts";
import { endedWith, ending } from "../ended.ts";
import { Frames } from "../frames.ts";
import { LastRuns, type Read } from "../last-run.ts";
import { printed as saying } from "../show.ts";
import { ownLines } from "../trace.ts";
import type { Files } from "../wasi.ts";
import CHECK from "./check.rb?raw";
import { addFiles, type Bundle, newFiles, readFile, runProgram, Trap } from "./engine.ts";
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
import { type Server as Ruby, startServer } from "./server.ts";
import { loadSite } from "./site.ts";
import STEPS from "./steps.rb?raw";

interface Config {
  version: string;
}

type Stream = "stdout" | "stderr";

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

/** What `statements` of ./server.rb says of a text. */
interface Statements {
  places: { title: string; range: Range; quiet: boolean }[];
  /** Of each line: its statement, as a place in `places`, and the local variables that it sets, up to which line. */
  lines: [number | null, [string, number][]][];
  globals: string[];
  constants: string[];
  classes: string[];
  unheard: number[];
}

/** Ends a program that is watched and goes on after the last step there is room for. */
class Enough extends Error {}

/** What `types` shows for a program without them. */
const NO_TYPES = "# The program defines no class, module, method or constant.\n";

const json = <T>(path: string) => fetch(path).then((r) => r.json() as Promise<T>);

async function start(): Promise<Server> {
  const [config, bytes, bundle, site] = await Promise.all([
    json<Config>("config.json"),
    fetch("ruby.wasm").then((r) => r.arrayBuffer()),
    json<Bundle>("ruby-lib.json"),
    loadSite(),
  ]);
  const module = await WebAssembly.compile(bytes);

  let stays: Ruby | undefined;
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
  const ask = async (text: string, produce: (server: Ruby) => Item[] | Promise<Item[]>) => {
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
  const parts = ({ document: { text, codeStart } }: ProduceContext) => ({
    program: text.slice(codeStart),
    before: text.slice(0, codeStart),
  });
  type Parts = ReturnType<typeof parts>;

  /** A file system built anew, library and all: whatever a program writes ends with its run. */
  const files = ({ program, before }: Parts) => {
    const root = newFiles();
    addFiles(root, bundle);
    addFiles(root, site.files);
    addFiles(root, {
      "main.rb": program,
      "playground/run.rb": RUN,
      "playground/place.rb": PLACE,
      "playground/hidden.rb": HIDDEN,
      "playground/hidden": before,
      "playground/there": site.there,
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
  const located = (root: Files, printed: string, { program, before }: Parts) => {
    const report = readFile(root, "playground/error");
    // Empty for an exception at no line of the program.
    if (report) return [uncaught(report, program)].filter((d) => d !== undefined);
    if (!refused(printed)) return [];
    // With the code before it: a name that is a variable there can change how a line reads.
    const lines = before.split("\n").length - 1;
    return syntaxErrors(before + program).map(({ range: { start, end }, ...rest }) => ({
      ...rest,
      range: {
        start: { ...start, line: start.line - lines },
        end: { ...end, line: end.line - lines },
      },
    }));
  };

  /** One run of the program on the files of `root`, in a Ruby of its own: `ruby script …`, its options before it. */
  const execute = async (
    context: ProduceContext,
    root: Files,
    script: string[],
    given: {
      stdin: string;
      argv: string[];
      print(stream: Stream, text: string): void;
      idle?: () => void;
      ask?: Read;
    },
  ): Promise<{ status: "ok" | "error"; items: Item[] }> => {
    const text = parts(context);
    const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
    let printed = "";
    const write = (stream: Stream, text: string) => {
      if (stream === "stderr") printed = (printed + text).slice(-20_000);
      given.print(stream, text);
    };

    /** The last byte, which is what a system keeps; none if Ruby stopped. */
    let status: number | undefined;
    /** How the program ended, where Ruby does not say so. */
    let end: string | undefined;
    try {
      const code = await runProgram(
        module,
        root,
        [...OPTIONS, ...script, ...given.argv],
        given.stdin,
        {
          write: (stream, chunk) => write(stream, decoders[stream].decode(chunk, { stream: true })),
          ...(given.idle ? { idle: given.idle } : {}),
          ...(given.ask ? { ask: given.ask } : {}),
        },
      );
      status = code & 0xff;
    } catch (error) {
      if (!(error instanceof Trap)) throw error;
      end = stopped(printed, error.deep);
    }
    for (const stream of ["stdout", "stderr"] as const) write(stream, decoders[stream].decode());
    if (status === 0) return { status: "ok", items: [] };

    const words = readFile(root, "playground/aborted");
    const explained =
      readFile(root, "playground/error") !== undefined ||
      refused(printed) ||
      (words !== undefined && printed.includes(words));
    if (status !== undefined && !explained) end = `${endedWith(status)}\n`;

    const marks = marked(located(root, printed, text), context.document.firstLine);
    return { status: "error", items: end === undefined ? marks : [ending(end), ...marks] };
  };

  const lastRuns = new LastRuns<never>();
  return {
    name: "ruby",
    version: config.version,
    // Each has a Ruby of its own; the others share the one that stays.
    sideBySide: ["run", "steps", "check"],
    produce: {
      run: (context) => {
        const text = parts(context);
        const script = text.before.trim() === "" ? "main.rb" : "/playground/hidden.rb";
        return lastRuns.run(context, async (_, read) => ({
          answer: await execute(context, files(text), [script], {
            stdin: context.stdin ?? "",
            argv: context.argv ?? [],
            print: context.print,
            // What was printed before the program sleeps is shown first.
            idle: () => context.emit([]),
            ask: read,
          }),
        }));
      },

      steps: (context) =>
        lastRuns.again(context, async ({ argv, input }) => {
          const { document, host } = context;
          const { places, lines, ...made } = server().call(
            "statements",
            document.text,
          ) as Statements;
          const isOwn = ownLines(document);
          const steps = new Frames((line) => {
            const at = line - 1 + document.firstLine;
            const place = places[lines[at]?.[0] ?? -1];
            return place && isOwn(at) ? { ...place, isQuiet: place.quiet } : undefined;
          });
          const root = files(parts(context));
          const own = lines.slice(document.firstLine);
          addFiles(root, {
            "playground/steps.rb": STEPS,
            "playground/program": [
              made.globals,
              made.constants,
              made.classes,
              made.unheard.map((line) => line - document.firstLine),
              ...own.map(([place, sets]) => {
                const begins = places[place ?? -1]?.range.start.line;
                return [
                  begins === undefined ? 0 : begins - document.firstLine + 1,
                  ...sets.flatMap(([name, end]) => [name, end - document.firstLine]),
                ];
              }),
            ]
              .map((names) => `${names.join("\t")}\n`)
              .join(""),
          });
          const decoder = new TextDecoder();
          let said: string | undefined;
          root.place("playground/steps")?.parent.entries.set("steps", {
            ...root.file(new Uint8Array()),
            told: (bytes) => {
              const moment = decoder.decode(bytes);
              if (moment === "end") said = "";
              else if (!steps.tell(moment)) throw new Enough();
            },
          });
          const print = (stream: Stream, text: string) => {
            if (said === undefined) steps.print(stream, text);
            else said += text;
          };
          const { status, items } = await execute(
            context,
            root,
            ["-r/playground/steps.rb", "/playground/hidden.rb"],
            { stdin: input.map((line) => `${line}\n`).join(""), argv, print },
          ).catch((error) => {
            if (error instanceof Enough) return { status: "ok" as const, items: [] };
            throw error;
          });
          const end = said ? [saying(said), ...items] : items;
          return { status, items: steps.items(end, host.kinds) };
        }),

      check: async (context) => {
        const { tests } = context;
        if (tests === undefined) return "ok";
        const { firstLine } = context.document;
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
          const said = new TextDecoder();
          const place = root.place("playground/report");
          place?.parent.entries.set("report", {
            ...root.file(new Uint8Array()),
            told: (bytes) => report.write(said.decode(bytes, { stream: true })),
          });
          let printed = "";
          const decoder = new TextDecoder();
          let why: string;
          try {
            const code = await runProgram(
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

      bytecode: ({ document }) =>
        ask(document.text, (ruby) => {
          const listing = ruby.call("bytecode", document.text) as string;
          const text = countFrom(listing, document.firstLine);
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
  };
}

serve(start());
