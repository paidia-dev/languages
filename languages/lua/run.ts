/**
 * The run worker of the Lua package: serves `run` and `bytecode` with Lua
 * 5.5 built to WebAssembly (lua.wasm, playground.c). `run` executes the
 * program in a fresh state and streams what it writes (`print`, `io.write`)
 * as `text/x-ansi`; a runtime or syntax error ends it with its message and
 * traceback on stderr, status `error`, and a diagnostic at its line. The reader's
 * input text is what `io.read`, `io.lines()` and `io.stdin` read, and their
 * arguments are `arg[1]` on.
 * `bytecode` lists the compiled chunk as `luac -l -l` does, each instruction
 * linked to its line.
 *
 * Nothing can interrupt Lua from outside, so a program that never ends is the
 * host's timeout, which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { loadEngine } from "./engine.ts";
import {
  LINE_BREAK,
  locate,
  programLines,
  syntaxRange,
  tidyListing,
  tidyTraceback,
} from "./messages.ts";
import PRELUDE from "./prelude.lua?raw";

interface Config {
  outputs: OutputDecl[];
}

type Stream = "stdout" | "stderr";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** A Lua string literal for the UTF-8 bytes of `text`. */
function luaString(text: string): string {
  let literal = '"';
  for (const byte of new TextEncoder().encode(text))
    literal +=
      byte >= 32 && byte < 127 && byte !== 34 && byte !== 92
        ? String.fromCharCode(byte)
        : `\\${String(byte).padStart(3, "0")}`;
  return `${literal}"`;
}

/** The two assignments the prelude reads: what the standard input holds, and the arguments. */
function inputs(stdin: string | undefined, argv: string[] | undefined): string {
  const list = (argv ?? []).map(luaString).join(", ");
  return `__pg_stdin = ${luaString(stdin ?? "")}\n__pg_argv = { ${list} }\n`;
}

async function start(config: Config) {
  const engine = await loadEngine(await fetch("lua.wasm").then((r) => r.arrayBuffer()));

  serve({
    name: "lua",
    version: engine.version,
    outputs: config.outputs,
    produce: {
      run: ({ document, context, emit, stdin, argv }) => {
        // Hidden and visible context files come first, in the same chunk, so
        // that a function they define is the program's. Lua then counts lines
        // from the context's first: `programLines` and `offset` undo that.
        const before = context
          .filter((c) => c.role === "prelude" || c.role === "setup")
          .map((c) => c.text.replace(/\n?$/, "\n"))
          .join("");
        const offset = before.split(LINE_BREAK).length - 1;
        const code = before + document.text;

        let pending: { stream: Stream; text: string } | undefined;
        // Output is sent at most every 40 ms, but the first write at once: a
        // program that then never ends (the timeout) still shows it.
        let flushed = Number.NEGATIVE_INFINITY;
        const flush = () => {
          if (pending === undefined) return;
          const item: Item = { kind: "text/x-ansi", data: pending };
          pending = undefined;
          flushed = performance.now();
          emit([item]);
        };
        const outcome = (() => {
          try {
            return engine.run(inputs(stdin, argv) + PRELUDE, code, (stream, text) => {
              const name: Stream = stream === 2 ? "stderr" : "stdout";
              if (pending !== undefined && pending.stream !== name) flush();
              pending = { stream: name, text: (pending?.text ?? "") + text };
              if (performance.now() - flushed > 40) flush();
            });
          } finally {
            flush();
          }
        })();
        if (outcome.status === 0) return "ok";

        const message = tidyTraceback(programLines(outcome.text, offset));
        const located = locate(outcome.text);
        const line = located === undefined ? undefined : located.line - offset;
        const items: Item[] = [
          {
            kind: "text/x-ansi",
            // The `id` keeps it apart from what the program wrote to stderr.
            id: "end",
            data: { stream: "stderr", text: `lua: ${message}\n` },
          },
        ];
        if (located !== undefined && line !== undefined && line >= 0) {
          const range = syntaxRange(document.text, { ...located, line });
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
  });
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<Config>)
    .then(start),
);
