/**
 * Checks of the built package that the conformance kit does not make: the event and the branch or tag that a page
 * names, the filters of a push, which jobs are skipped, and what only a run knows. Run under Node.js, in the world
 * the sandbox frame gives a worker, by the `github-actions-behaviour` check:
 *
 *   node languages/github-actions/behaviour.check.ts <package-dir>
 */
import { isDeepStrictEqual } from "node:util";
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

let failed = 0;
function expect(name: string, got: unknown, want: unknown) {
  const same = want instanceof RegExp ? want.test(String(got)) : isDeepStrictEqual(got, want);
  if (same) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${JSON.stringify(got)}, wanted ${want}`);
  }
}

const pkg = await startPackage(dir, { variant: 0 });

type Args = { event?: string; ref?: string };
async function produced(text: string, output: string, args: Args = {}) {
  const uri = pkg.open(text);
  const { items } = await pkg.produce({
    textDocument: { uri },
    ...{ output, args, trigger: "run" },
  });
  return (kind: string) => items.find((item) => item.kind.includes(kind))?.data;
}
/** What is said of the jobs, on one line. */
const said = async (text: string, args?: Args) =>
  String((await produced(text, "jobs", args))("text/plain")).split("\n")[0];
/** What a job's node says under its name. */
async function job(text: string, id: string, args?: Args) {
  const graph = (await produced(text, "jobs", args))("graph") as {
    nodes: { id: string; label: string }[];
  };
  return graph.nodes
    .find((node) => node.id === id)
    ?.label.split("\n")
    .slice(1);
}
/** The value of the workflow's first expression, or what it depends on. */
async function value(text: string, args?: Args) {
  const { rows } = (await produced(text, "expressions", args))("table") as { rows: string[][] };
  return rows[0]?.[0] ?? `? ${rows[0]?.[2]}`;
}

/** A workflow with these triggers, these lines in the job `a`, and jobs after it. */
const workflow = (on: string, a = "", more = "") =>
  `on: ${on}\njobs:\n  a:\n    runs-on: x\n    steps: [{ run: ls }]\n${a}${more}`;
const after = (id: string, needs: string, rest = "") =>
  `  ${id}:\n    needs: ${needs}\n    runs-on: x\n    steps: [{ run: ls }]\n${rest}`;
const shows = (on: string, expression: string) =>
  workflow(on, `    env:\n      X: \${{ ${expression} }}\n`);

const filtered = `{ push: { branches: [main, "v/*"], paths: [src/**] }, issues: { types: [opened] } }`;
expect(
  "a branch that a filter names, and a filter that only GitHub can judge",
  await said(workflow(filtered)),
  "For a push to the branch main, GitHub starts the job. This filter has to let it through: paths: src/**.",
);
expect(
  "a branch that may match a pattern",
  await said(workflow(filtered), { ref: "v/2" }),
  /This filter has to let it through: branches: main, v\/\*\. /,
);
expect(
  "a branch that the filters name, where the page names none",
  await said(workflow("{ push: { branches: ['v/*', master] } }")),
  "For a push to the branch master, GitHub starts the job.",
);
expect(
  "a branch that the filters leave out",
  await said(workflow("{ push: { branches-ignore: [dev] } }"), { ref: "dev" }),
  "A push to the branch dev does not start this workflow: its filters leave it out.",
);
expect(
  "a tag, where only branches are named",
  await said(workflow("{ push: { branches: [main] } }"), { ref: "refs/tags/v1" }),
  "A push to the tag v1 does not start this workflow: its filters leave it out.",
);
expect(
  "another event of the workflow, with its filter",
  await said(workflow(filtered), { event: "issues" }),
  "For the event issues on the branch main, GitHub starts the job. This filter has to let it through: types: opened.",
);
expect(
  "an event that the workflow does not have",
  await said(workflow("push"), { event: "release" }),
  "The event release does not start this workflow. Its events: push.",
);

const skipped = workflow(
  "[push, pull_request]",
  "    if: github.ref == 'refs/heads/main'\n",
  after("b", "a") + after("c", "[a, b]", "    if: always()\n"),
);
expect("a job runs", await job(skipped, "a"), ["on x", "1 step"]);
expect("a job whose `if` is false", await job(skipped, "a", { ref: "dev" }), [
  "on x",
  "1 step",
  "skipped",
]);
expect(
  "the jobs that need it are skipped too",
  await said(skipped, { event: "pull_request" }),
  /1 of 3/,
);
expect("save one that always runs", await job(skipped, "c", { ref: "dev" }), ["on x", "1 step"]);
const open = workflow("push", "    if: vars.DEPLOY\n", after("b", "a"));
expect("a job that only the run decides about", await job(open, "a"), [
  "on x",
  "1 step",
  "depends on vars.DEPLOY",
]);
expect("the next one depends on it", (await job(open, "b"))?.at(-1), "depends on a");

expect("a value of the event", await value(shows("push", "github.ref_name")), "main");
expect(
  "a branch by its own name",
  await value(shows("push", "github.ref_type"), { ref: "refs/heads/v1" }),
  "branch",
);
expect("a release has a tag", await value(shows("release", "github.ref")), "refs/tags/v1.0.0");
expect(
  "a pull request has its branch",
  await value(shows("pull_request", "github.head_ref"), { ref: "fix" }),
  "fix",
);
expect(
  "for other events GitHub does not promise it",
  await value(shows("pull_request_target", "github.head_ref == ''")),
  "? github.head_ref",
);
expect(
  "a workflow that is called does not know its event",
  await value(shows("workflow_call", "github.event_name == 'push'")),
  "? github.event_name",
);
const inputs = "{ workflow_dispatch: { inputs: { level: { default: quick } } }, push: }";
expect("an input has its default", await value(shows(inputs, "inputs.level")), "quick");
expect(
  "and is empty for another event",
  await value(shows(inputs, "format('[{0}]', inputs.level)"), { event: "push" }),
  "[]",
);
const twice =
  "{ workflow_dispatch: { inputs: { level: {} } }, workflow_call: { inputs: { level: { type: string } } } }";
expect(
  "one that somebody has to fill in is not known",
  await value(shows(twice, "inputs.level")),
  "? inputs.level",
);
expect(
  "the whole name of what a run knows",
  await value(shows("push", "github.event.commits[0].id || 'x'")),
  "? github.event.commits.0.id",
);

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
process.exit(0);
