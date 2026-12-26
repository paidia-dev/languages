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
import { ended, runner } from "../erlang/output.ts";
import { program } from "../erlang/places.ts";
import { FILE, startElixir } from "./machine.ts";

const TESTS = "tests.exs";

async function serveOutputs(): Promise<Server> {
  const [config, { ask, run, check }] = await Promise.all([
    fetch("config.json").then((r) => r.json() as Promise<{ version: string }>),
    runner(startElixir, "elixir", FILE, TESTS),
  ]);
  return {
    name: "elixir",
    version: config.version,
    sideBySide: ["run", "check", "quoted"],
    produce: {
      run,
      check,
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
