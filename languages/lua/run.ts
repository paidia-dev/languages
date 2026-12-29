/**
 * The run worker of the Lua package: serves `run`, `steps` and `bytecode` with Lua
 * 5.5 built to WebAssembly (lua.wasm, playground.c). `run` executes the
 * program in a fresh state and streams what it writes as `text/x-ansi`; a
 * runtime or syntax error ends it with its message and traceback on stderr,
 * status `error`, and a diagnostic at its line; `os.exit` with a status that is
 * not 0 ends it with a sentence that names the status. The reader's
 * input text is what `io.read`, `io.lines()` and `io.stdin` read, and their
 * arguments are `arg[1]` on. `require` finds the modules of the site's
 * libraries (./library.ts).
 * `steps` runs the program again, and shows what is in its variables after each
 * statement (./steps.lua).
 * `bytecode` lists the compiled chunk as `luac -l -l` does, each instruction
 * linked to its line.
 *
 * Nothing can interrupt Lua from outside, so a program that never ends is the
 * host's timeout, which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { Item } from "@paidia/protocol";
import { type ProduceContext, serve, type Server } from "@paidia/worker";
import { endedWith, ending, withoutInput } from "../ended.ts";
import { Frames } from "../frames.ts";
import { available, listLibraries, readLibraries } from "../libraries.ts";
import { loadEngine, preamble, type World } from "./engine.ts";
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
import WATCH from "./steps.lua?raw";
import { statements } from "./steps.ts";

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

  /** Runs the program. `said` is what there is to say of its end, unless it ended well. */
  function execute(context: ProduceContext, world: Pick<World, "write" | "watch">) {
    const { document, stdin, argv } = context;
    const before = preamble({ argv, available: modules }) + PRELUDE;
    const { status, text, exit } = engine.run(before, document.text, {
      stdin,
      atEnd: withoutInput(context),
      library: files,
      ...world,
    });
    const message = tidyTraceback(programLines(text, document.firstLine));
    const said = exit ? endedWith(exit) : status === 0 ? undefined : `lua: ${message}`;
    return { text, said: said === undefined ? undefined : ending(`${said}\n`) };
  }

  return {
    name: "lua",
    version: engine.version,
    produce: {
      run: (context) => {
        const { document, print } = context;
        const { text, said } = execute(context, {
          write: (stream, text) => print(stream === 2 ? "stderr" : "stdout", text),
        });
        if (!said) return "ok";
        const items: Item[] = [said];
        const located = locate(text);
        if (located !== undefined) {
          const range = syntaxRange(document.text, located);
          items.push({
            kind: "application/vnd.playground.diagnostics+json",
            data: [{ range, severity: 1, source: "lua", message: located.message }],
          });
        }
        return { status: "error", items };
      },

      steps: (context) => {
        const { preamble, placeOf } = statements(context.document);
        const steps = new Frames(placeOf);
        const { said } = execute(context, {
          write: (stream, text) => steps.print(stream === 2 ? "stderr" : "stdout", text),
          watch: { chunk: preamble + WATCH, tell: (moment) => steps.tell(moment) },
        });
        const items = steps.items(said ? [said] : [], context.host.kinds);
        return { status: said ? "error" : "ok", items };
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
