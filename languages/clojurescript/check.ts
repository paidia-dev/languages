/**
 * A page's tests of a program (docs/plan.md L67): `deftest` of `cljs.test`, one verdict each. They are
 * compiled after the program as a second text and run in its worker once its forms have (./program.ts).
 * Without an `ns` of their own they are in the program's namespace, and see all of it.
 */
import type { Item } from "@paidia/protocol";
import type { ProduceContext, Produced } from "@paidia/worker";
import { Checks, type Why, words } from "../checks.ts";
import { type Engine, FILE, type Problem, TESTS } from "./engine.ts";
import type { Broken, Execute } from "./execute.ts";
import { diagnostic, ownLines } from "./places.ts";

const joined = (parts: (string | undefined)[]) => parts.filter(Boolean).join(": ");

/** One failure of a test; its words, where it is an error. */
const why = ({ message, error, ...values }: Broken): Why =>
  error
    ? { message: joined([message, error.message]) }
    : { ...(message ? { message } : {}), ...values };

export async function check(
  engine: Engine,
  execute: Execute,
  asked: ProduceContext,
): Promise<Produced> {
  const { document, tests, signal } = asked;
  if (tests === undefined) return { status: "ok" };
  const { text, firstLine } = document;
  const checks = new Checks(asked);
  const answer = (status: "ok" | "error", problems: Problem[]): Produced => {
    const data = problems.flatMap((p) => diagnostic(p, text, firstLine) ?? []);
    const unique = data.filter(
      (d, i) => data.findIndex((e) => JSON.stringify(e) === JSON.stringify(d)) === i,
    );
    const items: Item[] = [{ kind: "application/vnd.playground.diagnostics+json", data: unique }];
    return unique.length > 0 ? { status, items } : { status };
  };
  /** Before any test: the reader's mistake is marked in the program, any other is a verdict. */
  const never = (problems: Problem[]): Produced => {
    const answered = answer("error", problems);
    if (typeof answered === "object" && answered.items) return answered;
    const [{ message, file, line } = { message: "no test ran" } as Problem] = problems;
    const place = file === TESTS && line ? `line ${line}: ` : "";
    checks.add({ name: TESTS, ok: false, message: `${place}${message}` });
    return { status: "error" };
  };

  // The next run's, once this one has answered.
  const renew = () => setTimeout(() => engine.renew());
  const program = await engine.compile(
    [
      { file: FILE, text, hidden: firstLine },
      { file: TESTS, text: tests, hidden: 0 },
    ],
    () => {},
  );
  // The compiler only warns of a name that is not there, and the tests would say so one by one.
  const wrong = program.problems
    .filter(
      ({ severity, file, message }) =>
        severity === "error" || (file === TESTS && message.startsWith("Use of undeclared Var")),
    )
    .map((p) => ownLines(p, firstLine));
  if (wrong.length > 0) {
    renew();
    return never(wrong);
  }

  const problems: Problem[] = [];
  let current: string | undefined;
  const { error } = await execute(program, {
    argv: [],
    input: "",
    // What the program prints is not shown.
    out: { print: () => {}, table: () => {} },
    signal,
    tests: {
      file: TESTS,
      begin: (name) => {
        current = name;
        checks.begin(name);
      },
      judged: (failures) => {
        for (const { error } of failures) if (error) problems.push({ severity: "error", ...error });
        const [first, ...more] = failures.map(why);
        const said =
          more.length > 0 ? { message: failures.map((f) => words(why(f))).join("\n") } : first;
        checks.add({ name: current ?? "", ok: failures.length === 0, ...said });
        current = undefined;
      },
    },
  }).finally(renew);
  if (!error) return answer(checks.close(TESTS), problems);
  if (current === undefined) return never([...problems, { severity: "error", ...error }]);
  // An error in no assertion's hands, such as a timer's.
  checks.add({ name: current, ok: false, message: error.message });
  return answer("error", [...problems, { severity: "error", ...error }]);
}
