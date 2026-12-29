/**
 * What the conformance kit does not ask of the logic packages, as a page drives their worker
 * (`startPackage`), under Node.js:
 *
 *   node languages/logic/behaviour.check.ts <logic> <linear-logic> <lambda> <calculus> <modal-logic>
 *
 * - Each output says what it should in each logic that a pragma names, and a drawing takes the page's
 *   colours and holds its font.
 * - A step is taken back, and a goal says which rules do not apply.
 * - Natural deduction: a proof is built by the buttons of its rules and assumptions alone, and no
 *   button or line reads `null`.
 * - The hints, taken one after the other, end in a proof.
 * - An error is marked where it is, and a second text in a cell is told as one.
 * - A goal that needs no classical rule is shown without one, in Run and in a goal closed by search.
 * - A calculus without a search offers neither the search nor a hint.
 * - What judges in another logic than Run says so.
 * - What is endless, cut or not there is said.
 */
import { itemsToText, type PackageClient, startPackage } from "@paidia/core/conformance";
import type { Item } from "@paidia/protocol";

const dirs = process.argv.slice(2);
if (dirs.length !== 5)
  throw new Error(
    "usage: behaviour.check.ts <logic> <linear-logic> <lambda> <calculus> <modal-logic>",
  );
const timeoutMs = 120_000;
const [logic, linear, lambda, calculus, modal] = (await Promise.all(
  dirs.map((dir) => startPackage(dir)),
)) as [PackageClient, PackageClient, PackageClient, PackageClient, PackageClient];

let failed = 0;
function expect(name: string, ok: boolean, got: unknown) {
  if (!ok) failed++;
  console.log(ok ? `ok   ${name}` : `FAIL ${name}: got ${JSON.stringify(got)?.slice(0, 2000)}`);
}

async function produce(pkg: PackageClient, text: string, output = "run") {
  const uri = pkg.open(text);
  const trigger = output === "run" || output === "proof" ? "run" : "demand";
  const { status, items } = await pkg.produce(
    { output, textDocument: { uri }, trigger },
    { timeoutMs },
  );
  return { uri, status, items: [...items], text: itemsToText(items) };
}

const KIND = "application/vnd.playground.";
const SVG = "image/svg+xml";
const PEIRCE = "((a -> b) -> a) -> a";
const FOUR = "[]p -> [][]p";
const REFUTED = [`${KIND}graph+json`];

/** What a text gives: a pragma, the text, the output, then a part of what is shown and the kinds among its items. */
const OUTPUTS: [PackageClient, string, string, string, string, string[]?][] = [
  [logic, "", "a -> b, b -> c |- a -> c", "run", "valid in classical logic\n"],
  [logic, "", "a -> b, b -> c |- a -> c", "countermodel", "no countermodel"],
  [logic, "", PEIRCE, "run", "valid in classical logic"],
  [logic, "intuitionistic", PEIRCE, "run", "not valid in intuitionistic logic"],
  // The worlds are the graph's, not its words'.
  [
    logic,
    "intuitionistic",
    PEIRCE,
    "countermodel",
    "the world below forces.\nWorld 0 forces each formula left of",
    REFUTED,
  ],
  [logic, "intuitionistic", PEIRCE, "proof", "no proof"],
  [logic, "minimal first-order", PEIRCE, "run", "not valid in minimal logic"],
  [
    logic,
    "",
    "exists x. P(x) |- forall x. P(x)",
    "countermodel",
    "a finite structure of 2 elements",
  ],
  [logic, "", "a -> b", "table", "", [`${KIND}table+json`]],
  [logic, "", "a -> b", "tableau", "", [`${KIND}tree+json`]],
  [linear, "", "A, A -o B |- B", "run", "provable in classical linear logic"],
  [linear, "", "A, A -o B |- B", "proof", "", [`${KIND}tree+json`]],
  // Resources are not copied; an exponential copies.
  [linear, "", "A |- A * A", "run", "unprovable"],
  [linear, "", "!A |- A * A", "run", "provable"],
  [linear, "intuitionistic", "A -o B, A |- B", "run", "provable in intuitionistic linear logic"],
  // The Lambek calculus keeps the order, and has the divisions \ and /.
  [linear, "lambek", "c / b, a, a \\ b |- c", "run", "provable in the Lambek"],
  [linear, "lambek", "a, b |- b * a", "run", "unprovable in the Lambek"],
  [linear, "intuitionistic", "A -o B, A |- B", "term", "f x"],
  [linear, "", "A * B |- B * A", "net", "An axiom link joins", [SVG]],
  [modal, "", FOUR, "run", "not valid in K"],
  [modal, "", FOUR, "countermodel", "At world 0 every formula left of", REFUTED],
  [modal, "S4", FOUR, "run", "valid in S4"],
  [modal, "S4", FOUR, "proof", "", [`${KIND}tree+json`]],
  // A system by its axioms.
  [modal, "KT4", FOUR, "run", "valid in S4"],
  [lambda, "", "\\x:a. \\y:b. x", "run", "a → (b → a)"],
  [lambda, "", "a -> b -> a", "run", "λx. λy. x"],
  [lambda, "", PEIRCE, "run", "empty"],
  [lambda, "", PEIRCE, "countermodel", "World 0 does not force the type", REFUTED],
  [lambda, "untyped", "(\\x. x) (\\y. y)", "run", "normal form: λy. y"],
  [lambda, "untyped", "(\\x. \\y. x) (\\z. z) (\\w. w)", "steps", "→ λz. z"],
  [calculus, "", PEIRCE, "run", "derivable in NK"],
  [calculus, "", PEIRCE, "proof", "", [`${KIND}tree+json`]],
  [calculus, "NJ", PEIRCE, "run", "not derivable in NJ"],
  [calculus, "", PEIRCE, "fitch", "hypothesis", [SVG]],
];
for (const [pkg, fragment, text, output, says, kinds = []] of OUTPUTS) {
  const got = await produce(pkg, `${fragment && `% fragment: ${fragment}\n`}${text}`, output);
  // Neither "unprovable" is "provable", nor "not valid" "valid".
  const at = got.text.indexOf(says);
  const said = at >= 0 && !/(not |\w)$/.test(got.text.slice(0, at));
  const right = kinds.every((kind) => got.items.some((item) => item.kind === kind));
  const drawn = got.items
    .filter((item) => item.kind === SVG)
    .every(
      ({ data, text }) =>
        Boolean(text) &&
        !/(fill|stroke)="(black|#)/.test(String(data)) &&
        /@font-face\{font-family:"Euler Math";src:url\(data:font\/woff2/.test(String(data)),
    );
  const ok = got.status === "ok" && said && right && drawn;
  expect(`${output}: ${fragment} ${text}`, ok, { ok: [said, right, drawn], ...got });
}

/** What cannot be read or typed: its status is an error, and Run says why. */
for (const [pkg, text, says] of [
  [logic, `% fragment: fuzzy\n${PEIRCE}`, "unknown logic"],
  [logic, "a -> |- b", "expected a formula"],
  [linear, "% fragment: intuitionistic\n|- ~A, A", ""],
  [modal, "[]p ->", ""],
  [lambda, "\\x:a. x x", "not well typed"],
] as const) {
  const got = await produce(pkg, text);
  expect(`refused: ${text}`, got.status === "error" && got.text.includes(says), got);
}
{
  // Beside the verdict, a pane shows the diagnostic only: the verdict says the error.
  const { status, items } = await produce(logic, "a -> |- b", "proof");
  const kinds = items.map((item) => item.kind).join();
  expect("a proof's pane", status === "error" && kinds === `${KIND}diagnostics+json`, items);
  const [found] = await logic.diagnostics(logic.open("a -> |- b"), { timeoutMs });
  expect("the error's place", found?.range.start.character === 5, found);
}

interface Button {
  id: string;
  title: string;
  args?: unknown;
}

const ASSUME = "Use the assumption";

/** A derivation being built: what its items show now, by their ids. */
class Steps {
  readonly #pkg: PackageClient;
  readonly #uri: string;
  readonly shown = new Map<string, Item>();
  /** All that a reader was ever shown, the buttons' titles too. */
  said = "";

  constructor(pkg: PackageClient, uri: string, items: readonly Item[]) {
    this.#pkg = pkg;
    this.#uri = uri;
    this.#take(items);
  }

  static async of(text: string, pkg = calculus): Promise<Steps> {
    const { uri, status, items } = await produce(pkg, text, "steps");
    if (status !== "ok") throw new Error(`${text}: ${itemsToText(items)}`);
    return new Steps(pkg, uri, items);
  }

  #take(items: readonly Item[]) {
    this.said += itemsToText(items);
    for (const { title } of items.flatMap((item) => this.buttons(item))) this.said += `${title}\n`;
    for (const item of items)
      if (item.op === "clear") this.shown.delete(item.id ?? "");
      else this.shown.set(item.id ?? "", item);
  }

  get finished(): boolean {
    return String(this.shown.get("status")?.data).startsWith("finished");
  }

  /** The open goals' items, the first first. */
  get goals(): Item[] {
    return [...this.shown].filter(([id]) => id.startsWith("goal-")).map(([, item]) => item);
  }

  buttons(item: Item | undefined): Button[] {
    return (item?.actions ?? []) as Button[];
  }

  /** Takes the hint on the first open goal, at most so many times. */
  async follow(most: number): Promise<void> {
    for (let i = 0; i < most && !this.finished; i++)
      for (const title of ["Hint", "Take the hint"]) {
        const [goal] = this.goals;
        await this.press(
          goal,
          this.buttons(goal).find((b) => b.title.startsWith(title)),
        );
      }
  }

  async press(item: Item | undefined, button: Button | undefined): Promise<void> {
    if (!item || !button) throw new Error(`no such button on ${JSON.stringify(item)}`);
    const { status, items } = await this.#pkg.action(
      {
        textDocument: { uri: this.#uri },
        output: "steps",
        item: item.id ?? "",
        action: button.id,
        args: button.args,
      } as never,
      { timeoutMs },
    );
    if (status !== "ok") throw new Error(`${button.title}: ${itemsToText(items)}`);
    this.#take(items);
  }

  /** Presses the first open goal's button that begins so; what the goal says then. */
  async ask(title: string): Promise<string> {
    const [goal] = this.goals;
    await this.press(
      goal,
      this.buttons(goal).find((b) => b.title.startsWith(title)),
    );
    return String(this.goals[0]?.data);
  }

  /** Takes these rules in turn, each on the first open goal that is no assumption. */
  async build(rules: readonly string[]): Promise<void> {
    const left = [...rules];
    for (let goal = this.goals[0]; goal; goal = this.goals[0]) {
      const buttons = this.buttons(goal);
      const assume = buttons.find((b) => b.title.startsWith(ASSUME));
      const title = assume ? assume.title : left.shift();
      await this.press(
        goal,
        buttons.find((b) => b.title === title),
      );
    }
  }
}

{
  const steps = await Steps.of("a /\\ b |- b /\\ a", logic);
  await steps.ask("∧R");
  const two = steps.goals.length;
  const derivation = steps.shown.get("derivation");
  await steps.press(
    derivation,
    steps.buttons(derivation).find((b) => b.id === "undo"),
  );
  const open = [two, steps.goals.length].join();
  expect("a rule opens two goals, and Undo leaves the one", open === "2,1", open);
}
for (const [pkg, text, why, hint] of [
  [
    logic,
    "forall x. P(x) |- P(c)",
    /not apply:[\s\S]*ax on .*: the axiom needs/,
    "∀L on ∀x. P(x), with c",
  ],
  [
    calculus,
    "% fragment: NJ\na /\\ b -> b /\\ a",
    /∧E₁: needs a formula \(a ∧ b → b ∧ a\) ∧ B, and no assumption/,
    "→I",
  ],
] as const) {
  const steps = await Steps.of(text, pkg);
  const said = await steps.ask("Why not");
  expect(`${text}: the rules that do not apply say why`, why.test(said), said);
  const hinted = await steps.ask("Hint");
  expect(`${text}: the hint`, hinted.includes(`hint: ${hint}`), hinted);
  await steps.ask("Take the hint");
  expect(`${text}: the hint is a step`, steps.said.includes("1 step taken"), steps.said);
}
{
  const steps = await Steps.of("% fragment: intuitionistic\na \\/ ~a", logic);
  const said = await steps.ask("Hint");
  const offered = steps.buttons(steps.goals[0]).some((b) => b.title.startsWith("Take the hint"));
  const ok = said.includes("this goal cannot be proved") && !offered;
  expect("a hint without a proof says so, and offers no step", ok, said);
}

for (const [fragment, text, rules] of [
  ["NK", "a, b |- a /\\ b", ["∧I"]],
  ["NK", "a \\/ ~a", ["RAA", "¬E, with A = a ∨ ¬a", "∨I₂", "¬I", "¬E, with A = a ∨ ¬a", "∨I₁"]],
  ["NJ", "a -> b |- a -> b", ["→I", "→E, with A = a"]],
  ["NJ", "a \\/ b |- b \\/ a", ["∨E, with A = a, B = b", "∨I₂", "∨I₁"]],
  ["NM", "a /\\ b |- b /\\ a", ["∧I", "∧E₂, with A = a", "∧E₁, with B = b"]],
  ["NK-DNE", "~~(a \\/ b) |- a \\/ b", ["¬¬E"]],
  [
    "NK-LEM",
    "a -> b, ~a -> b |- b",
    ["∨E, with A = a, B = ¬a", "LEM", "→E, with A = a", "→E, with A = ¬a"],
  ],
  ["NJ-defined", "a -> false, a |- b", ["⊥E", "→E, with A = a"]],
] as const) {
  const steps = await Steps.of(`% fragment: ${fragment}\n${text}`);
  const done = await steps.build(rules).catch((error: Error) => error.message);
  expect(`${fragment}: ${text} by buttons`, done === undefined && steps.finished, done);
  expect(`${fragment}: nothing reads null`, !/\bnull\b/.test(steps.said), steps.said);
}

{
  // The classical rule, by hand: a ∨ ¬a.
  const steps = await Steps.of("a \\/ ~a");
  for (const title of ["RAA", "¬E, with A = a ∨ ¬a"])
    await steps.press(
      steps.goals[0],
      steps.buttons(steps.goals[0]).find((b) => b.title === title),
    );
  const [first] = steps.goals;
  expect(
    "a goal lists the assumptions in force",
    String(first?.data).includes("assumptions in force: ¬(a ∨ ¬a)"),
    first,
  );
  await steps.press(
    first,
    steps.buttons(first).find((b) => b.title.startsWith(ASSUME)),
  );
  // The rest has a proof without a second RAA.
  const [rest] = steps.goals;
  await steps.press(
    rest,
    steps.buttons(rest).find((b) => b.id === "close"),
  );
  const tree = JSON.stringify(steps.shown.get("derivation")?.data);
  expect("a goal closed by search", steps.finished && tree.split("RAA").length === 2, tree);

  const hinted = await Steps.of("a, a -> b |- b");
  await hinted.follow(3);
  expect("the hints alone prove a goal, and need no RAA", hinted.finished, hinted.said);
  expect("a hint may be an assumption", hinted.said.includes(`Take the hint: ${ASSUME} a`), 0);
}
// Where an elimination stands on another, a hint for the goal alone would introduce what the last took apart.
for (const [fragment, text] of [
  ["NK", "(a /\\ b) /\\ c |- b"],
  ["NK-DNE", "((a -> b) /\\ (a -> c)), a |- b"],
  ["NK-LEM", "((a -> b) -> a) -> a"],
] as const) {
  const steps = await Steps.of(`% fragment: ${fragment}\n${text}`);
  await steps.follow(15);
  expect(`${fragment}: the hints prove ${text}`, steps.finished, steps.said);
}
{
  const steps = await Steps.of("a |- b");
  const [goal] = steps.goals;
  await steps.press(
    goal,
    steps.buttons(goal).find((b) => b.id === "close"),
  );
  const said = String(steps.goals[0]?.data);
  expect("a search without a proof says so", said.includes("this goal cannot be proved"), said);
}
{
  // The button spells a formula as the line of assumptions does.
  const steps = await Steps.of("~(a \\/ b \\/ c) |- false");
  const { data } = steps.goals[0] ?? {};
  const titles = steps.buttons(steps.goals[0]).map((b) => b.title);
  const ok = String(data).includes("¬(a ∨ b ∨ c)") && titles.includes("¬E, with A = a ∨ b ∨ c");
  expect("one spelling of a formula", ok, { data, titles });
}

/** Each error of a calculus' cell: where it is, from 1, and its message. */
for (const [text, place, message] of [
  ["a |- a\nb |- b", "2:1", "a cell holds one judgement, and another text begins here"],
  ["% fragment: LK\na |- a\nb |- b", "3:1", "a cell holds one judgement, and another text"],
  ["% fragment: LK\na |- )", "2:6", 'unexpected ")" at line 2, character 6'],
  ["a, b |- a /\\ )", "1:14", 'unexpected ")" at line 1, character 14'],
  ["a, b /\\ ) |- a", "1:9", 'unexpected ")" at line 1, character 9'],
  ["a |- b\n\n\n-> )", "4:4", 'unexpected ")" at line 4, character 4'],
] as const) {
  const [found] = await calculus.diagnostics(calculus.open(text), { timeoutMs });
  const { line = -1, character = -1 } = found?.range.start ?? {};
  const ok = place === `${line + 1}:${character + 1}` && found?.message.startsWith(message);
  expect(`the error of ${JSON.stringify(text)}`, ok === true, found);
}

for (const text of ["a, b |- a /\\ b", "a -> b, b -> c |- a -> c"]) {
  const { text: shown, items } = await produce(calculus, text, "proof");
  expect(`NK proves ${text} without RAA`, items.length === 1 && !shown.includes("RAA"), shown);
}
{
  const { text } = await produce(calculus, "((a -> b) -> a) -> a", "proof");
  expect("Peirce's law needs RAA", text.includes("RAA"), text);
}
for (const [fragment, text] of [
  ["LK", "a |- a"],
  ["LJ", "a |- a"],
  ["LM", "a |- a"],
  ["LL", "~a, a"],
  ["tableau", "T a, F a"],
]) {
  const steps = await Steps.of(`% fragment: ${fragment}\n${text}`);
  const offered = steps.buttons(steps.goals[0]).map((b) => b.title);
  expect(
    `${fragment} offers no search`,
    offered.length > 0 && !offered.some((title) => /search|hint/i.test(title)),
    offered,
  );
}

for (const output of ["table", "tableau"]) {
  const note = "judges in classical logic";
  const other = await produce(logic, "% fragment: intuitionistic\na \\/ ~a", output);
  expect(`the ${output} of an intuitionistic cell`, other.text.includes(note), other.text);
  const own = await produce(logic, "a \\/ ~a", output);
  expect(`the ${output} of a classical cell`, !own.text.includes(note), own.text);
}

{
  const { text } = await produce(lambda, "(a -> a) -> a -> a");
  expect(
    "a type with endlessly many terms",
    text.includes("infinitely many terms") && text.includes("λf. λx. f x"),
    text,
  );
  const omega = await produce(lambda, "% fragment: untyped\n(\\x. x x) (\\x. x x)", "steps");
  expect("a reduction that is cut", omega.text.includes("stopped after 200 steps"), omega.text);
}

{
  const { text } = await produce(linear, "% fragment: intuitionistic\nA, A -o B |- B", "steps");
  expect("a goal reads as the tree does", text.includes("goal 0: A, A ⊸ B ⊢ B"), text);
  const two = await produce(logic, "a |- a % the axiom\nb |- b");
  expect("two sequents in a cell", two.text.includes("a cell holds one sequent"), two.text);
}

await Promise.all([logic, linear, lambda, calculus, modal].map((pkg) => pkg.close()));
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
