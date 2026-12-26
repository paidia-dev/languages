/**
 * The logic packages in real browsers: each starts and runs, and an error is marked. What they
 * answer, the buttons of a proof and the drawings are `languages/logic/behaviour.check.ts`'s.
 */
import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

/** A text, what it prints, and what no text may end with. */
const PACKAGES = {
  logic: ["a -> b, b -> c |- a -> c", "valid in classical logic", " ->"],
  "linear-logic": ["A, A -o B |- B", "provable in classical linear logic", " -o"],
  "modal-logic": ["% fragment: S4\n[]p -> [][]p", "valid in S4", " ->"],
  lambda: ["\\x:a. \\y:b. x", "a → (b → a)", " )"],
  calculus: ["((a -> b) -> a) -> a", "derivable in NK", " ->"],
};

for (const [id, [text = "", says = "", wrong = ""]] of Object.entries(PACKAGES))
  test(`${id}: a run, and an error marked`, async ({ page }) => {
    test.skip(!hasPackage(id), "the package is not in the e2e directory (PLAYGROUND_PACKAGES)");
    test.setTimeout(120_000);
    await openHarness(page);
    await page.evaluate((id) => window.harness.load(id), id);
    await page.evaluate(
      ({ id, text }) => window.harness.editor(id, `playground:///${id}/main`, text),
      {
        id,
        text,
      },
    );
    const editor = page.locator(`#editor-${id}`);
    await editor.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(editor).toHaveAttribute("data-ran", /"status":"ok"/, { timeout: 60_000 });
    expect(await editor.getAttribute("data-ran")).toContain(says);

    // The text is one judgement, so the mistake goes to its end: a parser marks it there as a point.
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.insertText(wrong);
    const mark = editor.locator(".cm-lintRange-error, .cm-lintPoint-error");
    await expect(mark.first()).toBeAttached({ timeout: 60_000 });
  });
