import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///smtlib/main.smt2";
const PROGRAM = [
  "(declare-const x Int)",
  "(declare-fun f (Int) Int)",
  "(assert (and (> x 5) (< x 7) (= (f x) 3)))",
  "(check-sat)",
  "(get-model)",
  "",
].join("\n");

/** Prints 2^24 + 2^20 characters: each `s<n>` is twice the one before. */
const LONG_PROGRAM = [
  '(define-fun s0 () String "x")',
  ...Array.from({ length: 24 }, (_, i) => `(define-fun s${i + 1} () String (str.++ s${i} s${i}))`),
  "(simplify (str.++ s24 s20))",
  "",
].join("\n");

test.skip(
  !hasPackage("smtlib"),
  "the SMT-LIB package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("SMT-LIB decides a script, shows its model and a sort error, answers hover and completion", async ({
  page,
}) => {
  test.setTimeout(180_000);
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
  await page.evaluate(() => window.harness.load("smtlib"));

  await page.evaluate(({ uri, text }) => window.harness.editor("smtlib", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-smtlib");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: each answer at its command.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /define-fun x/, { timeout: 90_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as {
    status: string;
    streamed: { kind: string; data: unknown; source?: { start: { line: number } } }[];
  };
  expect(ran.status).toBe("ok");
  expect(ran.streamed[0]).toMatchObject({
    data: { stream: "stdout", text: "sat\n" },
    source: { start: { line: 3 } },
  });

  // The other outputs, each alone: the model as a table, a core with its assertion, a proof.
  const parts = await page.evaluate(async () => {
    const uri = "playground:///smtlib/parts.smt2";
    window.harness.open(
      "smtlib",
      uri,
      `(set-option :produce-unsat-cores true)
(set-option :produce-proofs true)
(declare-const x Int)
(assert (! (= x 6) :named six))
(check-sat)
(assert (! (< x 5) :named small))
(check-sat)
`,
    );
    const shown: Record<string, unknown[]> = {};
    for (const output of ["model", "core", "proof"])
      shown[output] = (await window.harness.run("smtlib", uri, output)).streamed;
    return shown;
  });
  expect(parts["model"]).toMatchObject([
    { data: "check-sat at line 5: sat\n" },
    {
      data: {
        rows: [
          ["x", "Int", "6"],
          ["six", "Bool", "true"],
        ],
      },
      source: { start: { line: 4 } },
    },
    { data: "check-sat at line 7: unsat, no model\n" },
  ]);
  expect(parts["core"]).toMatchObject([
    { data: "check-sat at line 5: sat, no unsat core\n" },
    { data: "check-sat at line 7: unsat\n" },
    {
      data: { rows: expect.arrayContaining([["small", "(< x 5)"]]) },
      source: { start: { line: 6 } },
    },
  ]);
  expect(parts["proof"]).toMatchObject([
    { data: "check-sat at line 5: sat, no proof\n" },
    { data: "check-sat at line 7: unsat\n" },
    { data: { language: "smtlib", text: expect.stringContaining("proof") } },
  ]);

  // A search that takes too long ends as `unknown`, with the reason; the script goes on.
  // Nobody knows whether 114 is a sum of three cubes.
  const hard = await page.evaluate(async () => {
    const uri = "playground:///smtlib/hard.smt2";
    window.harness.open(
      "smtlib",
      uri,
      `(set-option :timeout 1000)
(declare-const x Int) (declare-const y Int) (declare-const z Int)
(assert (= (+ (* x x x) (* y y y) (* z z z)) 114))
(check-sat)
(echo "after")
`,
    );
    const { streamed, result } = await window.harness.run("smtlib", uri);
    return {
      status: result.status,
      text: streamed.map((i) => (i.data as { text?: string }).text ?? "").join(""),
    };
  });
  expect(hard).toEqual({
    status: "ok",
    text: "unknown\n; stopped at a limit the script sets\nafter\n",
  });

  await expectLongPrint(page, "smtlib", "playground:///smtlib/long.smt2", LONG_PROGRAM);

  // Hover: a declared function with its sorts, and a command.
  const declared = await page.evaluate((uri) => window.harness.hover("smtlib", uri, 2, 34), URI);
  expect(JSON.stringify(declared)).toContain("(declare-fun f (Int) Int)");
  const command = await page.evaluate((uri) => window.harness.hover("smtlib", uri, 3, 4), URI);
  expect(JSON.stringify(command)).toContain("unsat");

  // Completion: a command, then a name the script declares.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("(get-un");
  const options = page.locator(".cm-tooltip-autocomplete");
  await expect(options).toContainText("get-unsat-core", { timeout: 30_000 });
  await page.keyboard.press("Escape");
  await page.keyboard.type("sat-core)\n(declare-const chickens Int)\n(assert (> chi");
  await expect(options).toContainText("chickens", { timeout: 30_000 });
  await page.keyboard.press("Escape");

  // A sort error: Z3's own, under the term, without a run.
  await page.keyboard.type('ckens "a"))\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toHaveText('(> chickens "a")', {
    timeout: 30_000,
  });

  expect(violations, violations.join("\n")).toEqual([]);
});
