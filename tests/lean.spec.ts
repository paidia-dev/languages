/**
 * Lean in a page: the package runs on a remote only (docs/plan.md L23). Nothing leaves the page
 * before the reader agrees; then a run, a proof's goals at the cursor, and an error under the
 * text.
 */
import { expect, test } from "./fixture.ts";
import { expectChecked, onRemote } from "./remote-page.ts";

const open = onRemote("lean");

const PROOF = [
  "#eval 6 * 7",
  "",
  "theorem zero_add' (n : Nat) : 0 + n = n := by",
  "  induction n with",
  "  | zero => rfl",
  "  | succ k ih => rw [← Nat.add_assoc, ih]",
].join("\n");

test("Lean runs on the remote once the reader agrees: a run, goals, an error", {
  tag: "@cross-browser",
}, async ({ page }) => {
  test.setTimeout(300_000);
  const playground = await open(page, PROOF);
  const output = playground.locator('.pg-output[data-output="run"]');
  await expect(output).toHaveAttribute("data-status", "ok", { timeout: 120_000 });
  await expect(output).toContainText("42");

  // The goals at the cursor, in the case of the induction that it is in.
  await playground.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Home");
  for (let i = 0; i < "| succ k ih => ".length; i++) await page.keyboard.press("ArrowRight");
  await playground.getByRole("tab", { name: "Goals" }).click();
  const goal = playground.locator(".pg-item-goals .pg-goal").first();
  await expect(goal.locator(".pg-goal-name")).toHaveText("case succ", { timeout: 60_000 });
  await expect(goal).toContainText("0 + (k + 1) = k + 1");

  // An error of Lean's, under the text.
  await playground.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("\nexample : 1 = 2 := rfl\n");
  await expect(playground.locator(".cm-lintRange-error").first()).toBeAttached({
    timeout: 60_000,
  });

  await expectChecked(page, playground, {
    code: "theorem right (n : Nat) : 0 + n = n := by omega\ntheorem gap (n : Nat) : n = n := sorry\n",
    tests: "theorem right (n : Nat) : 0 + n = n := sorry\ntheorem gap (n : Nat) : n = n := sorry\n",
    verdicts: [
      { ok: true, says: "right" },
      { ok: false, says: "Its proof has a gap: it rests on `sorry`." },
    ],
  });
});
