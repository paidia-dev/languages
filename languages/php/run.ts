/**
 * The run worker of the PHP package: serves `run` with PHP's command-line
 * interpreter (engine.ts), a fresh instance for each run. What the program
 * writes is streamed as text, HTML too. Where all of it is a web page (page.ts),
 * the page follows as an item of its own, drawn by the host.
 * PHP's messages (warnings, fatal errors, an uncaught exception with its
 * stack) go to stderr as PHP words them, and to a diagnostic at their line. The
 * page's hidden code runs first, as a file of its own (files.ts).
 * The reader's input text is STDIN (`fgets(STDIN)`, `readline()`,
 * `php://stdin`), and their arguments are `$argv[1]` on.
 *
 * Nothing can interrupt PHP from outside, so a program that never ends is the
 * host's timeout, which restarts this worker (the framework's
 * docs/protocol.md §4.4).
 */
import type { Item } from "@paidia/protocol";
import { serve, type Server } from "@paidia/worker";
import { endedWith, withoutInput } from "../ended.ts";
import { ahead, loadPhp, MAIN, type Outcome, SETUP } from "./engine.ts";
import { runFiles } from "./files.ts";
import { diagnostics, isError, stopped } from "./messages.ts";
import { PrintedPage } from "./page.ts";

/** How the program ended. The `id` keeps it apart from what the program wrote to stderr. */
const stderr = (text: string): Item => ({
  kind: "text/x-ansi",
  id: "end",
  data: { stream: "stderr", text },
});

async function start(): Promise<Server> {
  // The next run's instance is made while the reader looks at the last one's output.
  const instance = await ahead(await loadPhp());

  return {
    name: "php",
    produce: {
      run: async (context) => {
        const { document, print, stdin, argv, signal } = context;
        // The only wait: from here on a run holds the worker until it ends.
        const php = await instance();
        signal.throwIfAborted();

        const { hidden, code } = runFiles(document);

        const page = new PrintedPage();
        let outcome: Outcome;
        try {
          outcome = php.run(code.text, {
            ...(hidden === undefined ? {} : { setup: hidden.text }),
            ...(stdin === undefined ? {} : { stdin }),
            atEnd: withoutInput(context),
            ...(argv === undefined ? {} : { argv }),
            write(stream, text) {
              if (stream === "stdout") page.add(text);
              print(stream, text);
            },
          });
        } catch (error) {
          const why = stopped(error);
          if (why === undefined) throw error;
          return { status: "error", items: [stderr(`PHP stopped: ${why}.\n`)] };
        }

        const items: Item[] = [];
        if (page.text !== undefined) items.push({ kind: "text/html", data: page.text });
        const { status, reports } = outcome;
        if (status !== 0 && !reports.some(isError)) items.push(stderr(`${endedWith(status)}\n`));
        const data = [
          ...(hidden === undefined ? [] : diagnostics(hidden, SETUP, reports)),
          ...diagnostics(code, MAIN, reports),
        ];
        if (data.length > 0)
          items.push({ kind: "application/vnd.playground.diagnostics+json", data });
        return { status: status === 0 ? "ok" : "error", items };
      },
    },
  };
}

serve(start());
