import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectVerdicts } from "./check-tests.ts";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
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

test("Prolog answers queries as tables, answers hover and completion, and underlines a warning", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const violations: string[] = [];
  page.on("console", (m) => {
    // Firefox notes that X-Frame-Options yields to frame-ancestors (D18): by design.
    const text = m.text();
    if (
      /Content.Security.Policy|Refused to/i.test(text) &&
      !/Ignoring .x-frame-options./i.test(text)
    )
      violations.push(text);
  });
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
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

  await expectVerdicts(page, "prolog", "playground:///prolog/check.pl", {
    code: "total([], 0).\ntotal([X|Xs], S) :- total(Xs, S0), S is X * S0.\n",
    tests: [
      ":- begin_tests(total).",
      "test(none, S == 0) :- total([], S).",
      "test(two, S == 3) :- total([1, 2], S).",
      ":- end_tests(total).",
      "",
    ].join("\n"),
    verdicts: [
      "ok total:none",
      "FAIL total:two: wrong answer for S (compared using ==)\n    Expected: 3\n    Got:      0",
    ],
  });

  // A syntax error: status error, with SWI-Prolog's message, and the rest still answers.
  const broken = await page.evaluate(async () => {
    const uri = "playground:///prolog/broken.pl";
    window.harness.open("prolog", uri, "p(1).\np(2) :- .\n?- p(X).\n");
    const { streamed, result } = await window.harness.run("prolog", uri);
    return { status: result.status, text: JSON.stringify(streamed) };
  });
  expect(broken.status).toBe("error");
  expect(broken.text).toContain("Syntax error");
  expect(broken.text).toContain("main.pl:2");
  expect(broken.text).toContain('"rows":[["1"]]');

  // A query that never ends is stopped with an error and no answers.
  const loop = await page.evaluate(async () => {
    const uri = "playground:///prolog/loop.pl";
    window.harness.open("prolog", uri, "loop :- loop.\n?- loop.\n");
    const { streamed, result } = await window.harness.run("prolog", uri);
    return { status: result.status, text: JSON.stringify(streamed) };
  });
  expect(loop.status).toBe("error");
  expect(loop.text).toContain("inferences");

  await expectLongPrint(
    page,
    "prolog",
    "playground:///prolog/long.pl",
    // SWI-Prolog refuses a repeat count this large: 1024 writes.
    `?- forall(between(1, 1024, _), format("~*c", [${LONG / 1024}, 0'x])).\n`,
  );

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

  // The proof of the query at the cursor: the clauses that prove its first answer.
  const proof = await page.evaluate(
    ({ uri, line }) =>
      window.harness.run("prolog", uri, "proof", { line, character: 3 }).then((r) => ({
        status: r.result.status,
        text: JSON.stringify([...r.streamed, ...(r.result.items ?? [])]),
      })),
    { uri: URI, line: 7 },
  );
  expect(proof.status).toBe("ok");
  expect(proof.text).toContain("grandparent(tom, ann)");
  expect(proof.text).toContain("parent(bob, ann)");

  // Hover: the program's predicate with its clauses, and a built-in.
  const own = await page.evaluate((uri) => window.harness.hover("prolog", uri, 4, 4), URI);
  expect(JSON.stringify(own)).toContain("grandparent/2");
  const parent = await page.evaluate((uri) => window.harness.hover("prolog", uri, 4, 22), URI);
  expect(JSON.stringify(parent)).toContain("parent/2");
  expect(JSON.stringify(parent)).toContain("parent(tom, bob).");
  const builtin = await page.evaluate((uri) => window.harness.hover("prolog", uri, 8, 30), URI);
  expect(JSON.stringify(builtin)).toContain("atom_length/2");

  // Completion: the program's own predicate first.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("gran");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("grandparent", {
    timeout: 60_000,
  });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");

  // A singleton variable: SWI-Prolog's warning under the variable, while typing.
  await page.keyboard.insertText("lonely(X, Y) :- parent(X, _).\n");
  await expect(editor.locator(".cm-lintRange-warning").first()).toBeAttached({ timeout: 60_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});

test("Prolog does not run the program while it is only being checked", async ({ page }) => {
  test.setTimeout(300_000);
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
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
