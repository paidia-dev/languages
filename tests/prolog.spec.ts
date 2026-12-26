import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///prolog/main.pl";
const PROGRAM = [
  "parent(tom, bob).",
  "parent(tom, liz).",
  "parent(bob, ann).",
  "",
  "grandparent(X, Z) :- parent(X, Y), parent(Y, Z).",
  "",
  "?- parent(tom, Child).",
  "?- grandparent(tom, Who).",
  '?- format("hello~n"), atom_length(hello, N).',
  "",
].join("\n");

test.skip(
  !hasPackage("prolog"),
  "the Prolog package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

interface Streamed {
  kind: string;
  data: unknown;
}

test("Prolog answers queries as tables, and underlines a warning", async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("prolog"));

  await page.evaluate(({ uri, text }) => window.harness.editor("prolog", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-prolog");
  // The grammar colours the text before and after activation.
  await expect(editor.locator("[class*=pg-t-]").first()).toBeAttached();

  // Run: each query is echoed, and its answers follow as a table.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /hello/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as {
    status: string;
    streamed: Streamed[];
  };
  expect(ran.status).toBe("ok");
  const tables = ran.streamed
    .filter((i) => i.kind === "application/vnd.playground.table+json")
    .map((i) => i.data as { columns: string[]; rows: string[][] });
  expect(tables).toEqual([
    { columns: ["Child"], rows: [["bob"], ["liz"]] },
    { columns: ["Who"], rows: [["ann"]] },
    { columns: ["N"], rows: [["5"]] },
  ]);
  const printed = JSON.stringify(ran.streamed);
  expect(printed).toContain("?- grandparent(tom, Who).");
  // What the goal printed comes before its answers.
  expect(printed.indexOf("hello")).toBeLessThan(printed.indexOf('"columns":["N"]'));

  // A query that never ends is stopped with an error and no answers.
  const loop = await page.evaluate(async () => {
    const uri = "playground:///prolog/loop.pl";
    window.harness.open("prolog", uri, "loop :- loop.\n?- loop.\n");
    const { streamed, result } = await window.harness.run("prolog", uri);
    return { status: result.status, text: JSON.stringify(streamed) };
  });
  expect(loop.status).toBe("error");
  expect(loop.text).toContain("inferences");

  // A query's range is in characters of the document, whatever its tabs, line
  // ends and astral characters: the code item links to it.
  const placed = await page.evaluate(async () => {
    const uri = "playground:///prolog/placed.pl";
    window.harness.open("prolog", uri, "\t?- X = 1.\r\n% \u{1F600}\r\n\t?- Y = 2.\r\n");
    const { streamed } = await window.harness.run("prolog", uri);
    return streamed
      .filter((i) => i.kind === "application/vnd.playground.code+json")
      .map((i) => (i as unknown as { source: unknown }).source);
  });
  expect(placed).toEqual([
    { start: { line: 0, character: 1 }, end: { line: 0, character: 10 } },
    { start: { line: 2, character: 1 }, end: { line: 2, character: 10 } },
  ]);

  // A singleton variable: SWI-Prolog's warning under the variable, while typing.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("lonely(X, Y) :- parent(X, _).\n");
  await expect(editor.locator(".cm-lintRange-warning").first()).toBeAttached({ timeout: 60_000 });
});

test("Prolog does not run the program while it is only being checked", async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("prolog"));
  // Each hook and condition would raise an error if it ran; the singleton
  // warning shows that the check has finished.
  await page.evaluate(({ uri, text }) => window.harness.editor("prolog", uri, text), {
    uri: URI,
    text: [
      "term_expansion(_, _) :- throw(oops).",
      "goal_expansion(_, _) :- throw(oops).",
      "user:message_hook(_, _, _) :- throw(oops).",
      ":- if(throw(oops)).",
      ":- endif.",
      ":- throw(oops).",
      ":- initialization(throw(oops)).",
      "lonely(X, Y) :- true(X).",
      "",
    ].join("\n"),
  });
  const editor = page.locator("#editor-prolog");
  await expect(editor.locator(".cm-lintRange-warning").first()).toBeAttached({ timeout: 60_000 });
  await expect(editor.locator(".cm-lintRange-error")).toHaveCount(0);
});
