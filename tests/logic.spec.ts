import { expect, type Page, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { FULL, hasPackage } from "./sites.ts";

const have = (id: string) => hasPackage(id);

interface Item {
  kind: string;
  id?: string;
  op?: string;
  data: unknown;
  actions?: { id: string; title: string; args?: unknown }[];
}

const KIND = "application/vnd.playground.";

/** Opens a package in the harness page and gives a way to run its outputs. */
async function open(page: Page, id: string) {
  await openPage(page, `${FULL}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate((id) => window.harness.load(id), id);
  await page.evaluate((id) => window.harness.activate(id), id);
  let count = 0;
  const run = async (text: string, output = "run") => {
    const uri = `playground:///${id}/cell-${++count}.txt`;
    await page.evaluate(([id, uri, text]) => window.harness.open(id, uri, text), [
      id,
      uri,
      text,
    ] as const);
    const { streamed, result } = await page.evaluate(
      ([id, uri, output]) => window.harness.run(id, uri, output),
      [id, uri, output] as const,
    );
    const items = [...streamed, ...(result.items ?? [])] as Item[];
    // A drawing takes the page's colours, as black could not be read on a dark one, and holds its font.
    for (const { kind, data } of items)
      if (kind === "image/svg+xml") {
        expect(data).not.toMatch(/(fill|stroke)="(black|#)/);
        expect(data).toMatch(/@font-face\{font-family:"Euler Math";src:url\(data:font\/woff2/);
      }
    return { uri, status: result.status, items };
  };
  return { run, uri: (n: number) => `playground:///${id}/cell-${n}.txt` };
}

/** Presses a button of an item of output `steps`; the items it answers. */
async function press(page: Page, id: string, uri: string, item: Item | undefined, title: RegExp) {
  const action = item?.actions?.find((a) => title.test(a.title));
  expect(action, `a button ${title} on ${item?.id}`).toBeDefined();
  const { result } = await page.evaluate(
    ([id, uri, item, action, args]) => window.harness.action(id, uri, "steps", item, action, args),
    [id, uri, item?.id ?? "", action?.id ?? "", action?.args] as const,
  );
  expect(result.status).toBe("ok");
  return (result.items ?? []) as Item[];
}

const goal0 = (items: Item[]) => items.find((i) => i.id === "goal-0" && i.op === "replace");

const plain = (items: Item[]) =>
  items
    .filter((i) => i.kind === "text/plain")
    .map((i) => String(i.data))
    .join("");
const kinds = (items: Item[]) => items.map((i) => i.kind.replace(KIND, ""));

test.describe("logic", () => {
  test.skip(!have("logic"), "the logic package is not in the e2e directory (PLAYGROUND_PACKAGES)");

  test("proves, refutes, and takes its fragment from a pragma", async ({ page }) => {
    test.setTimeout(120_000);
    const { run } = await open(page, "logic");

    // A proof: the verdict, and the derivation as a tree in its own pane (D56).
    const chain = "a -> b, b -> c |- a -> c";
    const proof = await run(chain);
    expect(proof.status).toBe("ok");
    expect(plain(proof.items)).toBe("valid in classical logic\n");
    expect(kinds((await run(chain, "proof")).items)).toEqual(["tree+json"]);
    expect(plain((await run(chain, "countermodel")).items)).toContain("no countermodel");

    // Peirce's law: provable classically (the package's default) ...
    const peirce = "((a -> b) -> a) -> a";
    expect(plain((await run(peirce)).items)).toContain("valid in classical logic");
    // ... and not intuitionistically: a pragma changes the verdict, and a Kripke
    // model refutes it.
    const refuted = await run(`% fragment: intuitionistic\n${peirce}`);
    expect(plain(refuted.items)).toContain("not valid in intuitionistic logic");
    const model = await run(`% fragment: intuitionistic\n${peirce}`, "countermodel");
    expect(kinds(model.items)).toEqual(expect.arrayContaining(["graph+json", "table+json"]));
    expect(plain((await run(`% fragment: intuitionistic\n${peirce}`, "proof")).items)).toContain(
      "no proof",
    );
    const graph = model.items.find((i) => i.kind === `${KIND}graph+json`)?.data as {
      nodes: unknown[];
      edges: unknown[];
    };
    expect(graph.nodes.length).toBe(4);
    expect(graph.edges.length).toBe(4);
    // Qualifiers are allowed, and a word that names no logic is an error.
    expect(plain((await run(`% fragment: minimal first-order\n${peirce}`)).items)).toContain(
      "not valid in minimal logic",
    );
    const unknown = await run(`% fragment: fuzzy\n${peirce}`);
    expect(unknown.status).toBe("error");
    expect(plain(unknown.items)).toContain("unknown logic");

    // A first-order refutation is a finite structure.
    const structure = await run("exists x. P(x) |- forall x. P(x)", "countermodel");
    expect(plain(structure.items)).toContain("a finite structure of 2 elements");
    expect(kinds(structure.items)).toContain("table+json");

    // A syntax error: status error, and a diagnostic at the error.
    const broken = await run("a -> |- b");
    expect(broken.status).toBe("error");
    const diagnostics = broken.items.find((i) => i.kind === `${KIND}diagnostics+json`)?.data as {
      message: string;
      range: { start: { character: number } };
    }[];
    expect(diagnostics[0]?.range.start.character).toBe(5);
    expect(diagnostics[0]?.message).toContain("expected a formula");
    // Beside the verdict, a pane shows the diagnostic only: the verdict says the error.
    const besides = await run("a -> |- b", "proof");
    expect(besides.status).toBe("error");
    expect(kinds(besides.items)).toEqual(["diagnostics+json"]);

    // The truth table and the tableau, for classical propositional logic.
    const truth = await run("a -> b", "table");
    expect(kinds(truth.items)).toContain("table+json");
    const tableau = await run("a -> b", "tableau");
    expect(kinds(tableau.items)).toContain("tree+json");
  });

  test("builds a proof step by step with buttons, and takes a step back", async ({ page }) => {
    test.setTimeout(120_000);
    const { run, uri } = await open(page, "logic");
    const first = await run("a /\\ b |- b /\\ a", "steps");
    expect(first.status).toBe("ok");
    const goal = first.items.find((i) => i.id === "goal-0");
    const apply = goal?.actions?.find((a) => a.title.startsWith("∧R"));
    expect(apply).toBeDefined();

    // ∧R opens two goals.
    const stepped = await page.evaluate(
      ([id, uri, item, action, args]) =>
        window.harness.action(id, uri, "steps", item, action, args),
      ["logic", uri(1), "goal-0", apply?.id ?? "", apply?.args] as const,
    );
    expect(stepped.result.status).toBe("ok");
    const items = (stepped.result.items ?? []) as Item[];
    expect(items.filter((i) => i.id?.startsWith("goal-") && i.op === "replace").length).toBe(2);
    const derivation = items.find((i) => i.id === "derivation");
    const undo = derivation?.actions?.find((a) => a.id === "undo");
    expect(undo).toBeDefined();

    // Undo takes the step back: one goal again.
    const undone = await page.evaluate(
      ([id, uri, item, action, args]) =>
        window.harness.action(id, uri, "steps", item, action, args),
      ["logic", uri(1), "derivation", "undo", undo?.args] as const,
    );
    const after = (undone.result.items ?? []) as Item[];
    expect(after.filter((i) => i.id?.startsWith("goal-") && i.op === "replace").length).toBe(1);
    expect(after.some((i) => i.op === "clear")).toBe(true);
  });

  test("a goal's hint takes a step with its witness, and the rules that do not apply say why", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const { run, uri } = await open(page, "logic");
    const first = await run("forall x. P(x) |- P(c)", "steps");
    const why = await press(page, "logic", uri(1), goal0(first.items), /^Why not/);
    expect(String(goal0(why)?.data)).toContain("rules that do not apply:");
    expect(String(goal0(why)?.data)).toMatch(/ax on .*: the axiom needs/);
    const hinted = await press(page, "logic", uri(1), goal0(why), /^Hint$/);
    expect(String(goal0(hinted)?.data)).toContain("hint: ∀L on ∀x. P(x), with c");
    const taken = await press(page, "logic", uri(1), goal0(hinted), /^Take the hint/);
    expect(JSON.stringify(taken)).toContain("1 step taken");

    // A goal that cannot be proved: the hint says so, and offers no step.
    const lem = await run("% fragment: intuitionistic\na \\/ ~a", "steps");
    const none = await press(page, "logic", uri(2), goal0(lem.items), /^Hint$/);
    expect(String(goal0(none)?.data)).toContain("this goal cannot be proved");
    expect(goal0(none)?.actions?.some((a) => a.title.startsWith("Take the hint"))).toBe(false);
  });

  test("underlines a syntax error in the editor, and answers hover", async ({ page }) => {
    test.setTimeout(120_000);
    await openPage(page, `${FULL}/`);
    await expect(page.locator("html[data-ready=true]")).toBeAttached();
    await page.evaluate(() => window.harness.load("logic"));
    const uri = "playground:///logic/editor.logic";
    await page.evaluate(({ uri, text }) => window.harness.editor("logic", uri, text), {
      uri,
      text: "a -> b |- a /\\ b\na -> |- b\n",
    });
    const editor = page.locator("#editor-logic");
    await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });
    const hover = await page.evaluate((uri) => window.harness.hover("logic", uri, 0, 2), uri);
    expect(JSON.stringify(hover)).toContain("implication");
  });
});

test.describe("linear-logic", () => {
  test.skip(!have("linear-logic"), "the linear-logic package is not in the e2e directory");

  test("proves, refutes, and reads a mode from a pragma", async ({ page }) => {
    test.setTimeout(120_000);
    const { run } = await open(page, "linear-logic");
    const proof = await run("A, A -o B |- B");
    expect(plain(proof.items)).toContain("provable in classical linear logic");
    expect(kinds((await run("A, A -o B |- B", "proof")).items)).toContain("tree+json");
    // Resources are not copied; an exponential copies.
    expect(plain((await run("A |- A * A")).items)).toContain("unprovable");
    expect(plain((await run("!A |- A * A")).items)).toContain("provable");
    // Not in the intuitionistic mode: one formula on the right, and no negation.
    const mode = await run("% fragment: intuitionistic\nA -o B, A |- B");
    expect(plain(mode.items)).toContain("provable in intuitionistic linear logic");
    const refused = await run("% fragment: intuitionistic\n|- ~A, A");
    expect(refused.status).toBe("error");
    // The Lambek calculus keeps the order, and has the divisions \ and /.
    const lambek = "% fragment: lambek\n";
    expect(plain((await run(`${lambek}c / b, a, a \\ b |- c`)).items)).toContain(
      "provable in the Lambek",
    );
    expect(plain((await run(`${lambek}a, b |- b * a`)).items)).toContain(
      "unprovable in the Lambek",
    );
    // The λ-term of an intuitionistic proof, and the proof net of a multiplicative one.
    const term = await run("% fragment: intuitionistic\nA -o B, A |- B", "term");
    expect(JSON.stringify(term.items)).toContain("f x");
    const net = await run("A * B |- B * A", "net");
    expect(kinds(net.items)).toContain("image/svg+xml");
  });
});

test.describe("modal-logic", () => {
  test.skip(!have("modal-logic"), "the modal-logic package is not in the e2e directory");

  test("a system from a pragma decides axiom 4, with a derivation or a countermodel", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const { run } = await open(page, "modal-logic");
    const four = "[]p -> [][]p";
    const inK = await run(four);
    expect(plain(inK.items)).toContain("not valid in K");
    expect(kinds((await run(four, "countermodel")).items)).toEqual(
      expect.arrayContaining(["graph+json", "table+json"]),
    );
    const inS4 = await run(`% fragment: S4\n${four}`);
    expect(plain(inS4.items)).toContain("valid in S4");
    expect(kinds((await run(`% fragment: S4\n${four}`, "proof")).items)).toContain("tree+json");
    // A system by its axioms.
    expect(plain((await run(`% fragment: KT4\n${four}`)).items)).toContain("valid in S4");
    expect((await run("[]p ->")).status).toBe("error");
  });
});

test.describe("lambda", () => {
  test.skip(!have("lambda"), "the lambda package is not in the e2e directory");

  test("types a term, rejects an ill-typed one, and finds the terms of a type", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const { run } = await open(page, "lambda");
    const typed = await run("\\x:a. \\y:b. x");
    expect(plain(typed.items)).toContain("a → (b → a)");
    expect(plain(typed.items)).toContain("normal form");
    const bad = await run("\\x:a. x x");
    expect(bad.status).toBe("error");
    expect(plain(bad.items)).toContain("not well typed");
    const inhabited = await run("a -> b -> a");
    expect(plain(inhabited.items)).toContain("inhabited");
    expect(plain(inhabited.items)).toContain("λx. λy. x");
    const empty = await run("((a -> b) -> a) -> a");
    expect(plain(empty.items)).toContain("empty");
    expect(kinds((await run("((a -> b) -> a) -> a", "countermodel")).items)).toContain(
      "graph+json",
    );
    // The untyped calculus, by a pragma: reduction, and a principal type.
    const untyped = await run("% fragment: untyped\n(\\x. x) (\\y. y)");
    expect(plain(untyped.items)).toContain("normal form: λy. y");
    // The reduction streams its steps, one β step each.
    const steps = await run("% fragment: untyped\n(\\x. \\y. x) (\\z. z) (\\w. w)", "steps");
    expect(JSON.stringify(steps.items)).toContain("→ λz. z");
  });
});

test.describe("calculus", () => {
  test.skip(!have("calculus"), "the calculus package is not in the e2e directory");

  test("natural deduction: derivable in NK, not in NJ, drawn as a tree and a Fitch proof", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const { run } = await open(page, "calculus");
    const peirce = "((a -> b) -> a) -> a";
    const nk = await run(peirce);
    expect(plain(nk.items)).toContain("derivable in NK");
    expect(kinds((await run(peirce, "proof")).items)).toContain("tree+json");
    expect(plain((await run(`% fragment: NJ\n${peirce}`)).items)).toContain("not derivable in NJ");
    const fitch = await run(peirce, "fitch");
    expect(kinds(fitch.items)).toContain("image/svg+xml");
    expect(plain(fitch.items)).toContain("hypothesis");
    expect(plain((await run("a, b |- a /\\ b")).items)).toContain("derivable in NK");
  });

  test("natural deduction step by step: a hint from the search, and the rules that need a formula", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const { run, uri } = await open(page, "calculus");
    const first = await run("% fragment: NJ\na /\\ b -> b /\\ a", "steps");
    const hinted = await press(page, "calculus", uri(1), goal0(first.items), /^Hint$/);
    expect(String(goal0(hinted)?.data)).toContain("hint: →I");
    const why = await press(page, "calculus", uri(1), goal0(hinted), /^Why not/);
    expect(String(goal0(why)?.data)).toMatch(/∧E₁: needs B given/);
    const taken = await press(page, "calculus", uri(1), goal0(why), /^Take the hint/);
    expect(JSON.stringify(taken)).toContain("1 step taken");
  });
});
