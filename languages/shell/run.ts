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
import type { Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { run } from "./engine.ts";
import { fileTree } from "./files.ts";
import { located, SCRIPT, scriptLines } from "./messages.ts";
import { check } from "./shellcheck.ts";
import { writer, written } from "./writer.ts";

interface Config {
  version: string;
  outputs: OutputDecl[];
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";
const TREE = "application/vnd.playground.tree+json";

const compile = (file: string) =>
  fetch(file)
    .then((r) => r.arrayBuffer())
    .then((bytes) => WebAssembly.compile(bytes));

async function start(config: Config) {
  const shell = await compile("shell_engine_bg.wasm");
  // Only a page that shows `check` needs it here.
  let shellcheck: Promise<WebAssembly.Module> | undefined;

  serve({
    name: "shell",
    version: config.version,
    outputs: config.outputs,
    features: ["documentContext"],
    produce: {
      run: async ({ document, context, files, emit, stdin, argv, signal }) => {
        // The context files come first, in the same script; the shell then counts lines from
        // the first of them, which `scriptLines` undoes.
        const before = context
          .filter((c) => c.role === "prelude" || c.role === "setup")
          .map((c) => c.text.replace(/\n?$/, "\n"))
          .join("");
        const offset = before.split("\n").length - 1;

        let errors = "";
        const out = writer(emit);
        const outcome = await run(
          shell,
          {
            text: before + document.text,
            name: SCRIPT,
            args: argv ?? [],
            stdin: stdin ?? "",
            files,
          },
          (stream, raw) => {
            const text = stream === "stderr" ? scriptLines(raw, offset) : raw;
            if (stream === "stderr" && errors.length < 100_000) errors += text;
            out.write(stream, text);
          },
          signal,
        ).finally(out.flush);

        const items: Item[] = [];
        if ("stopped" in outcome) {
          items.push(written("stderr", `${SCRIPT}: ${outcome.stopped}\n`));
        } else if (outcome.status !== 0) {
          items.push(written("stderr", `The script exited with status ${outcome.status}.\n`));
        }
        const ok = "status" in outcome && outcome.status === 0;
        const places = located(document.text, errors, ok ? 2 : 1);
        if (places.length > 0) items.push({ kind: DIAGNOSTICS, data: places });
        const left = "files" in outcome && fileTree("Files", outcome.files);
        if (left) items.push({ kind: TREE, data: left });
        return { status: ok ? "ok" : "error", items };
      },

      check: async ({ document, firstLine }) => {
        shellcheck ??= compile("shellcheck.wasm");
        const found = check(await shellcheck, document.text)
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
  });
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<Config>)
    .then(start),
);
