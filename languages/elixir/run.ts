/**
 * The outputs of the Elixir package, on the BEAM (../erlang/popcorn.ts):
 *
 *   run     compiles and runs the text as `elixir main.exs` does a script, and at its end what
 *           it asked for then, such as ExUnit's tests; what it and its processes print streams
 *           as `text/x-ansi`, and what the compiler finds is marked at its place
 *   quoted  the text's syntax tree, as Elixir shows a quoted expression
 */
import type { OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { world } from "../erlang/machine.ts";
import { ended, runner } from "../erlang/output.ts";
import { program } from "../erlang/places.ts";
import { FILE, startElixir } from "./machine.ts";

async function serveOutputs(): Promise<void> {
  const [config, { ask, run }] = await Promise.all([
    fetch("config.json").then(
      (r) => r.json() as Promise<{ version: string; outputs: OutputDecl[] }>,
    ),
    runner(startElixir, "elixir", FILE),
  ]);
  serve({
    name: "elixir",
    version: config.version,
    outputs: config.outputs,
    produce: {
      run,
      quoted: async ({ document, firstLine, signal }) => {
        const { text } = program(document.text, firstLine);
        const answer = await ask({ do: "quoted", text, file: FILE }, signal);
        if (answer.status !== "ok") return ended(answer, document.text, "elixir", firstLine);
        const data = { language: "elixir", text: answer.text ?? "" };
        return { status: "ok", items: [{ kind: "application/vnd.playground.code+json", data }] };
      },
    },
  });
}

world.starting(serveOutputs());
