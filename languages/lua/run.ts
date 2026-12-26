/**
 * The run worker of the Lua package: serves `run` and `bytecode` with Lua
 * 5.5 built to WebAssembly (lua.wasm, playground.c). `run` executes the
 * program in a fresh state and streams what it writes as `text/x-ansi`; a
 * runtime or syntax error ends it with its message and traceback on stderr,
 * status `error`, and a diagnostic at its line; `os.exit` with a status that is
 * not 0 ends it with a sentence that names the status. The reader's
 * input text is what `io.read`, `io.lines()` and `io.stdin` read, and their
 * arguments are `arg[1]` on. `require` finds the modules of the site's
 * libraries (./library.ts).
 * `bytecode` lists the compiled chunk as `luac -l -l` does, each instruction
 * linked to its line.
 *
 * Nothing can interrupt Lua from outside, so a program that never ends is the
 * host's timeout, which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { Item } from "@paidia/protocol";
import { serve, type Server } from "@paidia/worker";
import { endedWith, withoutInput } from "../ended.ts";
import { available, listLibraries, readLibraries } from "../libraries.ts";
import { loadEngine, preamble } from "./engine.ts";
import type { LuaLibrary } from "./library.ts";
import {
  LINE_BREAK,
  locate,
  programLines,
  syntaxRange,
  tidyListing,
  tidyTraceback,
} from "./messages.ts";
import PRELUDE from "./prelude.lua?raw";

async function start(): Promise<Server> {
  const [engine, libraries] = await Promise.all([
    fetch("lua.wasm")
      .then((r) => r.arrayBuffer())
      .then(loadEngine),
    listLibraries(),
  ]);
  const files = new Map(
    (await readLibraries<LuaLibrary>(libraries)).flatMap((l) => Object.entries(l.files)),
  );
  const modules = available(libraries);

  return {
    name: "lua",
    version: engine.version,
    produce: {
      run: (context) => {
        const { document, print, stdin, argv } = context;
        const before = preamble({ argv, available: modules }) + PRELUDE;
        const outcome = engine.run(before, document.text, {
          write: (stream, text) => print(stream === 2 ? "stderr" : "stdout", text),
          stdin,
          atEnd: withoutInput(context),
          library: files,
        });
        if (outcome.exit) {
          print("stderr", `${endedWith(outcome.exit)}\n`);
          return "error";
        }
        if (outcome.status === 0) return "ok";

        const message = tidyTraceback(programLines(outcome.text, document.firstLine));
        const located = locate(outcome.text);
        const items: Item[] = [
          {
            kind: "text/x-ansi",
            // The `id` keeps it apart from what the program wrote to stderr.
            id: "end",
            data: { stream: "stderr", text: `lua: ${message}\n` },
          },
        ];
        if (located !== undefined) {
          const range = syntaxRange(document.text, located);
          items.push({
            kind: "application/vnd.playground.diagnostics+json",
            data: [{ range, severity: 1, source: "lua", message: located.message }],
          });
        }
        return { status: "error", items };
      },

      bytecode: ({ document }) => {
        const outcome = engine.list(document.text);
        if (outcome.status !== 0)
          return {
            status: "error",
            items: [
              {
                kind: "text/x-ansi",
                data: { stream: "stderr", text: `${outcome.text}\n` },
              },
            ],
          };
        const listing = tidyListing(outcome.text);
        const lines = listing.text.split("\n");
        const source = document.text.split(LINE_BREAK);
        const mappings = listing.lines.map((l) => ({
          from: {
            start: { line: l.line, character: 0 },
            end: { line: l.line, character: (lines[l.line] ?? "").length },
          },
          to: {
            start: { line: l.source, character: 0 },
            end: { line: l.source, character: (source[l.source] ?? "").length },
          },
        }));
        return {
          status: "ok",
          items: [
            {
              kind: "application/vnd.playground.code+json",
              data: { language: "text", text: listing.text, mappings },
            },
          ],
        };
      },
    },
  };
}

serve(start());
