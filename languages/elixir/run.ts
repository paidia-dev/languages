/**
 * The outputs of the Elixir package, on the BEAM (../erlang/popcorn.ts):
 *
 *   run     compiles and runs the text as `elixir main.exs` does a script, and at its end what
 *           it asked for then, such as ExUnit's tests; what it and its processes print streams
 *           as `text/x-ansi`, and what the compiler finds is marked at its place
 *   check   runs the page's tests, by ExUnit, after the program (docs/plan.md L67)
 *   quoted  the text's syntax tree, as Elixir shows a quoted expression
 */
import { serve, type Server } from "@paidia/worker";
import { Checks, Report, secret } from "../checks.ts";
import { type Answer, type Finding, Halted } from "../erlang/machine.ts";
import { ended, placed, runner, why, written } from "../erlang/output.ts";
import { program } from "../erlang/places.ts";
import { FILE, startElixir } from "./machine.ts";

const TESTS = "tests.exs";
const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

async function serveOutputs(): Promise<Server> {
  const [config, { ask, run }] = await Promise.all([
    fetch("config.json").then((r) => r.json() as Promise<{ version: string }>),
    runner(startElixir, "elixir", FILE),
  ]);
  return {
    name: "elixir",
    version: config.version,
    sideBySide: ["run", "check", "quoted"],
    produce: {
      run,
      check: async (asked) => {
        const { document, tests, signal } = asked;
        if (tests === undefined) return "ok";
        const checks = new Checks(asked);
        const mark = secret();
        const found = new Map<string, Finding>();
        const report = new Report(
          checks,
          (message, line) => {
            const [said = ""] = message.split("\n");
            if (line !== "")
              found.set(line + said, { line: Number(line), column: 0, severity: 1, message: said });
            return message;
          },
          mark,
        );
        const marked = (list: Finding[]) => {
          const data = placed(list, document, "elixir");
          return data.length > 0 ? [{ kind: DIAGNOSTICS, data }] : [];
        };
        let answer: Answer;
        try {
          answer = await ask(
            {
              do: "run",
              ...program(document),
              file: FILE,
              stdin: "",
              argv: [],
              tests,
              mark,
            },
            signal,
            // What the program prints is not shown.
            {
              write: written((stream, text) => {
                if (stream === "stderr") report.write(text);
              }),
            },
          );
        } catch (error) {
          if (!(error instanceof Halted)) throw error;
          answer = { status: "error", text: error.message };
        }
        if (report.ended)
          return { status: checks.close(TESTS), items: marked([...found.values()]) };
        const reason = why(answer)?.trim() || "The program ended here.";
        if (report.stop(reason)) return { status: "error", items: marked([...found.values()]) };
        // It never came to a test.
        const own = marked((answer.diagnostics ?? []).filter((d) => d.severity === 1));
        if (own.length > 0) return { status: "error", items: own };
        checks.add({ name: TESTS, ok: false, message: answer.tests ?? reason });
        return "error";
      },
      quoted: async ({ document, signal }) => {
        const { text } = program(document);
        const answer = await ask({ do: "quoted", text, file: FILE }, signal);
        if (answer.status !== "ok") return ended(answer, document, "elixir");
        const data = { language: "elixir", text: answer.text ?? "" };
        return { status: "ok", items: [{ kind: "application/vnd.playground.code+json", data }] };
      },
    },
  };
}

serve(serveOutputs());
