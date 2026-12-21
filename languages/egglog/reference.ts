/**
 * Writes the package's `reference.json` (names.ts) from the source of egglog's crates. Run by
 * modules/languages/egglog.nix.
 *
 *   node languages/egglog/reference.ts <egglog> <egglog-ast> <egglog-experimental> <out.json>
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { entries, fileComment, itemComment, options, primitives, variants } from "./docs.ts";
import type { Reference } from "./names.ts";

const [egglog, ast, experimental, out] = process.argv.slice(2);
if (!egglog || !ast || !experimental || !out) {
  throw new Error("usage: reference.ts <egglog> <egglog-ast> <egglog-experimental> <out.json>");
}
const read = (...path: string[]) => readFile(join(...path), "utf8");
const extension = (name: string) => read(experimental, "src", `${name}.rs`);

const scheduling = fileComment(await extension("scheduling"));
const costs = fileComment(await extension("set_cost"));
const sources: Record<string, Map<string, string>> = {
  commands: variants(await read(egglog, "src/ast/mod.rs"), "GenericCommand"),
  actions: variants(await read(ast, "src/generic_ast.rs"), "GenericAction"),
  schedules: entries(scheduling),
  extensions: entries(fileComment(await extension("lib"))),
};
const from = (source: string, key: string): string => {
  const text = sources[source]?.get(key);
  if (!text) throw new Error(`egglog's source says nothing of ${key} (${source})`);
  return text;
};
const change = from("actions", "Change");

const commands: Reference["commands"] = {
  sort: from("commands", "Sort"),
  datatype: from("commands", "Datatype"),
  "datatype*": "Declares several datatypes and sorts that name each other.",
  constructor: from("commands", "Constructor"),
  function: from("commands", "Function"),
  relation: from("commands", "Relation"),
  let: from("actions", "Let"),
  rule: from("commands", "Rule"),
  rewrite: from("commands", "Rewrite"),
  birewrite: from("commands", "BiRewrite"),
  ruleset: from("commands", "AddRuleset"),
  "unstable-combined-ruleset": from("commands", "UnstableCombinedRuleset"),
  "with-ruleset": itemComment(await extension("sugar/with_ruleset"), "pub struct WithRuleset"),
  for: itemComment(await extension("sugar/for"), "pub struct For"),
  run: `\`(run 5)\` runs the rules at most five times, \`(run rules 5)\` those of a ruleset. In a schedule: ${from("schedules", "run")}`,
  "run-schedule": scheduling,
  "run-with": from("schedules", "run-with"),
  "let-scheduler": from("schedules", "let-scheduler"),
  saturate: from("schedules", "saturate"),
  seq: from("schedules", "seq"),
  repeat: from("schedules", "repeat"),
  eval: from("schedules", "eval"),
  check: from("commands", "Check"),
  fail: from("commands", "Fail"),
  extract: from("commands", "Extract"),
  "multi-extract": fileComment(await extension("multi_extract")),
  "keep-best": fileComment(await extension("keep_best")),
  "with-dynamic-cost": costs,
  "set-cost": costs,
  "print-function": from("commands", "PrintFunction"),
  "print-size": from("commands", "PrintSize"),
  "print-stats": from("commands", "PrintOverallStatistics"),
  "print-table-stats": fileComment(await extension("table_stats")),
  push: from("commands", "Push"),
  pop: from("commands", "Pop"),
  set: from("actions", "Set"),
  union: from("actions", "Union"),
  delete: change,
  subsume: change,
  panic: "Ends the run with a message, when a rule whose action it is matches.",
  primitive: from("extensions", "primitive"),
  "unstable-fresh!": from("extensions", "unstable-fresh!"),
  "get-size!": fileComment(await extension("size")),
};

const sorts = join(egglog, "src/sort");
const definitions = [
  await read(egglog, "src/lib.rs"),
  await extension("rational"),
  ...(await Promise.all((await readdir(sorts)).sort().map((file) => read(sorts, file)))),
];
const reference: Reference = {
  commands,
  primitives: Object.fromEntries(primitives(definitions)),
  options: options(await read(egglog, "src/ast/parse.rs")),
};
if (Object.keys(reference.primitives).length < 100) throw new Error("few primitives were read");
await writeFile(out, JSON.stringify(reference));
