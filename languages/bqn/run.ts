/**
 * The run worker of the BQN package, on CBQN in WebAssembly (engine.ts):
 *
 *   run      runs the program as `bqn main.bqn` runs a file, in a fresh CBQN: streams what it
 *            prints (`text/x-ansi`), then shows the last line's value as CBQN's REPL does
 *            (`text/plain`). An error is CBQN's own report on stderr, and a diagnostic at the
 *            innermost place it names. `•GetLine` and `•term.CharB` read the reader's input text,
 *            `•args` holds their arguments.
 *   explain  draws how each statement is parsed, by CBQN's `)explain`. It runs nothing.
 *
 * Nothing interrupts CBQN from outside, so a program that never ends is the host's timeout,
 * which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { Item } from "@paidia/protocol";
import { serve, type Server } from "@paidia/worker";
import { endedWith, withoutInput } from "../ended.ts";
import { FILE, loadEngine } from "./engine.ts";
import { diagnostic } from "./places.ts";
import { plain, statements } from "./tokens.ts";

/** How the program ended. The `id` keeps it apart from what the program wrote to stderr. */
const stderr = (text: string): Item => ({
  kind: "text/x-ansi",
  id: "end",
  data: { stream: "stderr", text },
});

/** Whether the REPL would show the program's value: not an assignment's, nor what `•Show` printed. */
function shows(text: string): boolean {
  const last = statements(text).at(-1);
  const [first] = last?.tokens.filter((t) => t.type !== "space" && t.type !== "newline") ?? [];
  return (
    last !== undefined &&
    !last.assigns &&
    !["•show", "•out", "•exit"].includes(plain(first?.text ?? ""))
  );
}

async function start(): Promise<Server> {
  const engine = await loadEngine();
  return {
    name: "bqn",
    version: __CBQN_VERSION__,
    produce: {
      run: async (context) => {
        const { document, print, stdin, argv } = context;
        const { firstLine } = document;
        const seen = document.text.split("\n").slice(firstLine).join("\n");
        /** CBQN counts lines from the first hidden one, the reader from the first they see. */
        const own = (text: string) =>
          text.replace(/^main\.bqn:(\d+):$/gm, (_, n: string) =>
            Number(n) > firstLine ? `${FILE}:${Number(n) - firstLine}:` : `setup.bqn:${n}:`,
          );

        const outcome = await engine.run(
          document.text,
          { argv: argv ?? [], stdin: stdin ?? "", atEnd: withoutInput(context), show: shows(seen) },
          print,
        );
        if (outcome.failure) {
          const mark = diagnostic(outcome.failure, document.text, firstLine);
          return {
            status: "error",
            items: [
              stderr(own(outcome.failure.report)),
              ...(mark
                ? [{ kind: "application/vnd.playground.diagnostics+json", data: [mark] } as const]
                : []),
            ],
          };
        }
        if (outcome.exit)
          return { status: "error", items: [stderr(`${endedWith(outcome.exit)}\n`)] };
        return {
          status: "ok",
          items:
            outcome.value !== undefined
              ? [{ kind: "text/plain", data: `${tidy(outcome.value)}\n` }]
              : [],
        };
      },

      explain: async ({ document }) => {
        const names = new Set<string>();
        const drawings: string[] = [];
        for (const statement of statements(document.text)) {
          const first = statement.tokens.find((t) => t.type !== "space" && t.type !== "newline");
          if ((first?.start ?? 0) < document.codeStart) {
            for (const n of statement.defines) names.add(plain(n));
            continue;
          }
          const text = statement.tokens
            .map((t) => t.text)
            .join("")
            .trim();
          const result = await engine.explain(text, [...names]);
          if ("failure" in result)
            return {
              status: "error",
              items: [
                ...(drawings.length > 0
                  ? [{ kind: "text/plain", data: drawings.join("\n") } as const]
                  : []),
                stderr(result.failure.report),
              ],
            };
          drawings.push(tidy(result.drawing));
          for (const n of statement.defines) names.add(plain(n));
        }
        return { status: "ok", items: [{ kind: "text/plain", data: drawings.join("\n") }] };
      },
    },
  };
}

/** What CBQN draws, without the blanks it leaves at the right. */
const tidy = (drawn: string): string => drawn.replaceAll(/ +$/gm, "");

declare const __CBQN_VERSION__: string;

serve(start());
