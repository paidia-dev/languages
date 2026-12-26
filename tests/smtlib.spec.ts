import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///smtlib/main.smt2";
const PROGRAM = [
  "(declare-const x Int)",
  "(declare-fun f (Int) Int)",
  "(assert (and (> x 5) (< x 7) (= (f x) 3)))",
  "(check-sat)",
  "(get-model)",
  "",
].join("\n");

test.skip(
  !hasPackage("smtlib"),
  "the SMT-LIB package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("SMT-LIB decides a script, gives up a hard search, and shows a sort error", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openHarness(page);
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

  // A sort error: Z3's own, under the term, without a run.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type('(declare-const chickens Int)\n(assert (> chickens "a"))\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toHaveText('(> chickens "a")', {
    timeout: 30_000,
  });
});
