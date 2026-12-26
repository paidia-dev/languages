/**
 * The run worker of the Uiua package: `run` evaluates the program with Uiua's interpreter in
 * WebAssembly (engine/), streams what it prints (`text/x-ansi`) and the pictures of `&ims`, then shows what it left on the
 * stack, as `uiua run` does: a value as Uiua draws it (`text/plain`), and an array that is a
 * picture as a picture (`image/svg+xml`, engine/src/image.rs). The compiler's remarks come first,
 * on stderr; an error ends the run with Uiua's own report there; each has a diagnostic at its
 * place. `check` runs a page's tests after the program, one verdict each (engine/src/check.rs;
 * docs/plan.md L67). `&sc`, `&rs 0` and `&ru 0` read the reader's input text, `&args` their arguments.
 *
 * Nothing interrupts the interpreter from outside, so a program that never ends is the host's
 * timeout, which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import { serve, type Server } from "@paidia/worker";
import { Checks, Report } from "../checks.ts";
import { endedWith } from "../ended.ts";
import { loadEngine } from "./engine.ts";
import { errorItems, remarkItems, valueItems } from "./values.ts";

/** What the page's tests are called. */
const TESTS = "tests.ua";

/** The stream of the pictures that `&ims` shows, as SVG (engine/src/backend.rs). */
const PICTURE = 3;

async function start(): Promise<Server> {
  const engine = await loadEngine();
  return {
    name: "uiua",
    version: engine.version,
    produce: {
      run: ({ document: { text: all, firstLine, codeStart }, emit, print, stdin, argv }) => {
        const [hidden, code] = [all.slice(0, codeStart), all.slice(codeStart)];
        const outcome = engine.run(hidden, code, argv ?? [], stdin ?? "", (stream, text) => {
          if (stream === PICTURE) emit([{ kind: "image/svg+xml", data: text }]);
          else print(stream === 2 ? "stderr" : "stdout", text);
        });
        return {
          status: outcome.ok ? "ok" : "error",
          items: [...valueItems(outcome.values), ...remarkItems(outcome, firstLine)],
        };
      },
      check: (asked) => {
        const { text, firstLine, codeStart } = asked.document;
        if (asked.tests === undefined) return { status: "ok" };
        const checks = new Checks(asked);
        const report = new Report(checks);
        const [hidden, code] = [text.slice(0, codeStart), text.slice(codeStart)];
        const outcome = engine.check(hidden, code, asked.tests, (line) => report.write(line));
        const items = errorItems(outcome.diagnostics, firstLine);
        if (outcome.ok) return { status: checks.close(TESTS), items };
        const why = outcome.exit === undefined ? outcome.tests : endedWith(outcome.exit);
        if (!(why && report.stop(why)) && (why || items.length === 0))
          checks.add({ name: TESTS, ok: false, message: why ?? outcome.report?.trimEnd() ?? "" });
        return { status: "error", items };
      },
    },
  };
}

serve(start());
