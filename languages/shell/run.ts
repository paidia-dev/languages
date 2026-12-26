/**
 * The run worker of the shell package: serves `run` with Bashkit (engine.ts) and `check` with
 * ShellCheck (shellcheck.ts).
 *
 * `run` executes the script in a fresh shell with a file system in memory and streams what it
 * writes; a status other than 0 is said at the end. What the shell said of a line is a diagnostic
 * there, a warning if the script went on and ended well. The files it leaves behind come last, as a
 * tree. The reader's input text is the script's standard input, their arguments `$1` on, and
 * the files a page puts beside the code are in its directory. While a script sleeps, another
 * playground's may run: each has a shell of its own, and a Stop ends its own. Nothing can interrupt
 * a script that computes without end: that is the host's timeout, which restarts this worker (the
 * framework's docs/protocol.md §4.4).
 *
 * `check` lists what ShellCheck says about the script, for a page that wants that alone.
 */
import type { Item } from "@paidia/protocol";
import { serve, type Server } from "@paidia/worker";
import { endedWith } from "../ended.ts";
import { run } from "./engine.ts";
import { fileTree } from "./files.ts";
import { located, SCRIPT, scriptLines } from "./messages.ts";
import { check } from "./shellcheck.ts";

interface Config {
  version: string;
}

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";
const TREE = "application/vnd.playground.tree+json";

/** How the script ended. The `id` keeps it apart from what the script wrote to stderr. */
const ended = (text: string): Item => ({
  kind: "text/x-ansi",
  id: "end",
  data: { stream: "stderr", text },
});

const compile = (file: string) =>
  fetch(file)
    .then((r) => r.arrayBuffer())
    .then((bytes) => WebAssembly.compile(bytes));

async function start(config: Config): Promise<Server> {
  const shell = await compile("shell_engine_bg.wasm");
  // Only a page that shows `check` needs it here.
  let shellcheck: Promise<WebAssembly.Module> | undefined;

  return {
    name: "shell",
    version: config.version,
    sideBySide: ["run", "check"],
    produce: {
      run: async ({ document, print, stdin, argv, signal }) => {
        const { text: script, firstLine, files } = document;
        let errors = "";
        const outcome = await run(
          shell,
          {
            text: script,
            name: SCRIPT,
            args: argv ?? [],
            stdin: stdin ?? "",
            files,
          },
          (stream, raw) => {
            if (stream === "stderr" && errors.length < 100_000) errors += raw;
            print(stream, stream === "stderr" ? scriptLines(raw, firstLine) : raw);
          },
          signal,
        );

        const items: Item[] = [];
        if ("stopped" in outcome) {
          items.push(ended(`${SCRIPT}: ${outcome.stopped}\n`));
        } else if (outcome.status !== 0) {
          items.push(ended(`${endedWith(outcome.status, "The script")}\n`));
        }
        const ok = "status" in outcome && outcome.status === 0;
        const places = located(script, errors, ok ? 2 : 1);
        if (places.length > 0) items.push({ kind: DIAGNOSTICS, data: places });
        const left = "files" in outcome && fileTree("Files", outcome.files);
        if (left) items.push({ kind: TREE, data: left });
        return { status: ok ? "ok" : "error", items };
      },

      check: async ({ document: { text, firstLine, files } }) => {
        shellcheck ??= compile("shellcheck.wasm");
        const found = check(await shellcheck, text, files)
          .filter((f) => f.range.start.line >= firstLine)
          .map(({ fix: _, ...diagnostic }) => diagnostic);
        return {
          status: found.some((f) => f.severity === 1) ? "error" : "ok",
          items:
            found.length > 0
              ? [{ kind: DIAGNOSTICS, data: found }]
              : [{ kind: "text/plain", data: "ShellCheck finds nothing to improve." }],
        };
      },
    },
  };
}

serve(
  fetch("config.json")
    .then((r) => r.json() as Promise<Config>)
    .then(start),
);
