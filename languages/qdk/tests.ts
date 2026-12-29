/**
 * A page's tests (docs/plan.md L67, L105).
 *
 * - **Q#:** the operations of the tests that have the attribute `@Test()`, as Q#'s own test runner takes them.
 *   They stand in one file with the reader's program. One has passed when it ends without an error.
 * - **OpenQASM** has no tests of its own. Those of a page are a program that does what the reader's should, after
 *   the same hidden lines. Both run up to their first measurement, and the quantum states there are compared,
 *   but for a global phase, which no measurement tells. The first line, if it is a comment, names the test.
 */
import type { Item } from "@paidia/protocol";
import type { ProduceContext, Produced } from "@paidia/worker";
import { Checks } from "../checks.ts";
import { type State, stateText } from "./chart.ts";
import { errorItems, fileOf, messageOf, programOf, ran, run, type Start } from "./engine.ts";
import { stepsOf } from "./steps.ts";
import type { Failure } from "qsharp-lang/lib/web/qsc_wasm.js";

const MAX_STEPS = 2000;
/** How much two states have to be one: the debugger gives four digits. */
const CLOSE = 0.999;

/** The state before the first measurement of a program, and why there is none. */
function before(fresh: Start, { document }: ProduceContext, text: string) {
  const { steps, more, failures } = stepsOf(fresh(1), document, text, MAX_STEPS);
  // What stands in the braces of a loop has steps of its own.
  const at = steps.findIndex(({ text }) => /^[^{]*\bmeasure\b/.test(text));
  const last = at < 0 ? steps.at(-1) : steps[at - 1];
  const state: State = last?.state ?? new Map();
  const long = more && at < 0 ? ["The program is too long to compare its state."] : [];
  return { state, failures, wrong: [...failures.map(messageOf), ...long] };
}

/** How much two states are one, from 0 to 1. The digits that the debugger leaves out count for neither. */
function overlap(one: State, other: State): number {
  let [real, imaginary] = [0, 0];
  for (const [name, [a, b]] of one) {
    const [c, d] = other.get(name) ?? [0, 0];
    real += a * c + b * d;
    imaginary += a * d - b * c;
  }
  const size = (state: State) =>
    [...state.values()].reduce((sum, [a, b]) => sum + a * a + b * b, 0);
  return (real ** 2 + imaginary ** 2) / (size(one) * size(other));
}

export function check(fresh: Start, context: ProduceContext): Produced {
  const { document, tests } = context;
  if (tests === undefined) return "ok";
  const checks = new Checks(context);
  const file = fileOf(document);
  // An error without a place in the reader's code is the verdict's to tell.
  const failed = (failures: Failure[]): Item[] =>
    errorItems(failures, document).filter((item) => item.kind.endsWith("diagnostics+json"));

  if (document.languageId === "qsharp") {
    const program = programOf(document, `${document.text}\n${tests}`);
    const code = tests.replace(/\/\/.*/g, "");
    const names = code.matchAll(/@Test\(\)\s*(?:internal\s+)?(?:operation|function)\s+(\w+)/g);
    let wrong: Failure[] = [];
    for (const [, name = ""] of names) {
      checks.begin(name);
      run(
        fresh(1),
        program,
        (event) => {
          if (event.type !== "Result") return;
          if (event.success) return checks.add({ name, ok: true });
          const { errors } = event.result;
          wrong = errors;
          checks.add({ name, ok: false, message: errors.map(messageOf).join("\n") });
        },
        { entry: `${file.split(".")[0]}.${name}()` },
      );
    }
    const status = checks.close(`tests.${file.split(".")[1]}`);
    return { status: ran(wrong) ? status : "error", items: failed(wrong) };
  }

  const name = /^\s*\/\/\s*(.+)/.exec(tests)?.[1] ?? "The quantum state";
  checks.begin(name);
  const hidden = document.text.slice(0, document.codeStart);
  const [mine, wanted] = [
    before(fresh, context, document.text),
    before(fresh, context, hidden + tests),
  ];
  const wrong = [...mine.wrong, ...wanted.wrong];
  if (wrong.length > 0) {
    checks.add({ name, ok: false, message: wrong.join("\n") });
    checks.close(name);
    return { status: "error", items: failed(mine.failures) };
  }
  const ok = overlap(mine.state, wanted.state) > CLOSE;
  checks.add({
    name,
    ok,
    ...(ok ? {} : { expected: stateText(wanted.state), got: stateText(mine.state) || "no qubit" }),
  });
  return checks.close(name);
}
