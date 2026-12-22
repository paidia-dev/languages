/**
 * The outputs of the Erlang package, on either virtual machine (run-beam.ts, run-atomvm.ts):
 *
 *   run    compiles the program with OTP's compiler, loads it and calls `main/0`, `main/1`
 *          (with the reader's arguments, as `escript` does) or `start/0`; what it and its
 *          processes print streams as `text/x-ansi`, and an exception ends it as Erlang's
 *          shell prints it, with a diagnostic at its line
 *   core   the program in Core Erlang, the compiler's intermediate language
 *   beam   the program's BEAM instructions
 *
 * In both listings, the lines that come from a line of the program are linked to it.
 */
import type { OutputDecl } from "@paidia/protocol";
import { type ProduceContext, type Produced, serve } from "@paidia/worker";
import { assemblyListing, coreListing, type Listing } from "./listing.ts";
import { type Machine, world } from "./machine.ts";
import { ended, runner } from "./output.ts";
import { FILE, lines, program } from "./places.ts";

interface Config {
  version: string;
  outputs: OutputDecl[];
}

async function serveOutputs(startMachine: () => Promise<Machine>): Promise<void> {
  const [config, { ask, run }] = await Promise.all([
    fetch("config.json").then((r) => r.json() as Promise<Config>),
    runner(startMachine, "erlang", FILE),
  ]);

  const list =
    (what: "core" | "asm", listing: (text: string) => Listing) =>
    async ({ document, firstLine, signal }: ProduceContext): Promise<Produced> => {
      const answer = await ask(
        { do: what, ...program(document.text, firstLine), file: FILE },
        signal,
      );
      if (answer.status !== "ok") return ended(answer, document.text, "erlang", firstLine);
      const { text, from } = listing(answer.text ?? "");
      const shown = lines(text);
      const source = lines(document.text);
      const whole = (line: number, of: string[]) => ({
        start: { line, character: 0 },
        end: { line, character: (of[line] ?? "").length },
      });
      return {
        status: "ok",
        items: [
          {
            kind: "application/vnd.playground.code+json",
            data: {
              language: "erlang",
              text,
              mappings: from
                .map((m) => ({ line: m.line, source: m.source - 1 + firstLine }))
                .filter((m) => m.source < source.length)
                .map((m) => ({ from: whole(m.line, shown), to: whole(m.source, source) })),
            },
          },
        ],
      };
    };

  serve({
    name: "erlang",
    version: config.version,
    outputs: config.outputs,
    produce: { run, core: list("core", coreListing), beam: list("asm", assemblyListing) },
  });
}

/** The worker is ready once its virtual machine is. */
export function start(startMachine: () => Promise<Machine>): void {
  world.starting(serveOutputs(startMachine));
}
