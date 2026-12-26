/**
 * A page's tests of an expression (docs/plan.md L67): what the tests' file gives `lib.runTests`, or
 * would, a set of `{ expr, expected }`, one verdict each. The file imports the reader's text as
 * `./main.nix`. `runTests` names only the tests that fail, and an error in one ends them all: so the
 * tests are compared here, by the same rule, one after the other in the file's order. Nix ends at an
 * error, and the tests after it run in a new evaluator.
 */
import type { Item } from "@paidia/protocol";
import type { ProduceContext, Produced } from "@paidia/worker";
import { Checks, Report as Lines, secret } from "../checks.ts";
import { type Job, launch } from "../command.ts";
import type { Engine } from "./evaluate.ts";
import { DIRECTORY, marks, PROGRAM, type Report } from "./messages.ts";

const TESTS = "tests.nix";

/**
 * Runs the tests from the one numbered `from`, and tells of each through `trace`, which Nix writes at
 * once. `runTests` is another function for the tests' file alone: what it is given is what it gives.
 */
const driver = (mark: string, from: number) => `
let
  lib = import <nixpkgs/lib>;
  own = lib // {
    runTests = tests: tests;
    debug = lib.debug // { runTests = tests: tests; };
  };
  file = builtins.scopedImport {
    import = path: if path == <nixpkgs/lib> then own else import path;
  } ./${TESTS};
  tests = if builtins.isFunction file then file { } else file;
  place = name:
    let at = builtins.unsafeGetAttrPos name tests;
    in if at == null then [ 0 0 ] else [ at.line at.column ];
  names = lib.sortOn place (
    tests.tests or (builtins.filter (lib.hasPrefix "test") (builtins.attrNames tests))
  );
  say = event: text: builtins.trace
    ("${mark}" + event + " " + builtins.replaceStrings [ "\\\\" "\\n" ] [ "\\\\\\\\" "\\\\n" ] text);
  show = value: builtins.unsafeDiscardStringContext (
    lib.generators.toPretty { multiline = false; allowPrettyValues = true; } value
  );
  run = name:
    let test = tests.\${name};
    in say "begin" name (
      if test.expr == test.expected then say "ok" "" null
      else say "expected" (show test.expected) (say "got" (show test.expr) (say "failed" "" null))
    );
in
builtins.seq (builtins.foldl' (_: name: run name) null (lib.drop ${from} names)) (say "end" "" null)
`;

export async function check(engine: Engine, asked: ProduceContext): Promise<Produced> {
  const { document, tests, signal } = asked;
  if (tests === undefined) return { status: "ok" };
  const { module, script, library } = engine;
  const checks = new Checks(asked);
  const errors: Report[] = [];
  const answer = (status: "ok" | "error"): Produced => {
    const items: Item[] = marks(errors, document.text);
    return items.length > 0 ? { status, items } : { status };
  };
  const mark = secret();
  const lines = new Lines(checks, undefined, mark);
  for (;;) {
    const job: Job = {
      module,
      env: { NIX_PATH: library.path, HOME: DIRECTORY },
      // Not a file: the program could read the mark there.
      argv: ["-E", driver(mark, lines.begun)],
      cwd: DIRECTORY,
      files: {
        ...library.files,
        ...Object.fromEntries(
          document.files.map(({ name, text }) => [`${DIRECTORY}/${name}`, text]),
        ),
        [PROGRAM]: document.text,
        [`${DIRECTORY}/${TESTS}`]: tests,
      },
      stdin: "",
    };
    const began = lines.begun;
    let last: Extract<Report, { message: string }> | undefined;
    const why = await new Promise<string>((resolve, reject) => {
      signal.throwIfAborted();
      const end = launch(script, job, {
        said: (all) => {
          for (const said of all) {
            // What the program traces is not shown.
            if ("stream" in said && said.stream === "stderr") lines.write(said.text);
            else if ("event" in said && (said.event as Report).type === "error")
              last = said.event as typeof last;
          }
        },
        ended: (status) => resolve(`Nix ended with exit status ${status}.`),
        failed: (reason) => resolve(`Nix broke down: ${reason}.`),
      });
      signal.addEventListener(
        "abort",
        () => {
          end();
          reject(signal.reason);
        },
        { once: true },
      );
    });
    if (lines.ended) return answer(checks.close(TESTS));
    const own = last?.at.some(({ path }) => path === PROGRAM);
    if (last && own && !errors.some((e) => "message" in e && e.message === last?.message))
      errors.push(last);
    // Nix reads a file whole before it runs any of it: no test reaches a program that it cannot read.
    if (
      last &&
      own &&
      /^(syntax error|undefined variable|attribute '.*' already defined)/.test(last.message)
    )
      return answer("error");
    if (lines.begun > began) {
      lines.stop(last?.message ?? why);
      continue;
    }
    const at = last?.at.find(({ path }) => path === `${DIRECTORY}/${TESTS}`);
    const message = last?.message ?? why;
    checks.add({ name: TESTS, ok: false, message: at ? `line ${at.line}: ${message}` : message });
    return answer("error");
  }
}
