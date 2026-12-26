/**
 * Rocq with MathComp in a page: the package runs on a remote only (docs/plan.md L46). Nothing
 * leaves the page before the reader agrees; then a run with MathComp, a proof's goals at the
 * cursor, and an error under the text. The worker is the browser package's adapter, whose steps
 * and tags `languages/rocq/verify.ts` asks for.
 */
import { expect, test } from "./fixture.ts";
import { onRemote } from "./remote-page.ts";

const open = onRemote("rocq-server");

const PROOF = [
  'Set Warnings "-notation-overridden".',
  "From mathcomp Require Import boot.",
  "Eval compute in 7 \\in [seq x <- iota 0 10 | odd x].",
  "Set Generate Goal Names.",
  "Lemma add_zero : forall n : nat, n + 0 = n.",
  "Proof. induction n.",
].join("\n");

test("Rocq runs on the remote once the reader agrees: a run with MathComp, goals, an error", {
  tag: "@cross-browser",
}, async ({ page }) => {
  test.setTimeout(300_000);
  const playground = await open(page, PROOF);
  const output = playground.locator('.pg-output[data-output="run"]');
  await expect(output).toContainText("= true", { timeout: 120_000 });

  // The goals at the cursor, each with the name of its case.
  await playground.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await playground.getByRole("tab", { name: "Goals" }).click();
  await expect(playground.locator(".pg-goal-name")).toHaveText(["?O", "?S"], { timeout: 60_000 });

  // An error of Rocq's, under the text.
  await playground.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("\nAbort.\nCheck missing.\n");
  await expect(playground.locator(".cm-lintRange-error").first()).toBeAttached({
    timeout: 60_000,
  });
});
