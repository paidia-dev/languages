/**
 * A chat's items drawn outside the element (the framework's docs/plan.md D65), with a real
 * language: the logic package's proof steps, which a `for` element follows
 * and whose buttons act through the playground. The same page and elements as `tests/chat.spec.ts`, which uses
 * the echo fixture alone.
 */
import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { FULL, hasPackage } from "./sites.ts";

test.skip(
  !hasPackage("logic"),
  "the logic package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test.beforeEach(async ({ page }) => {
  await openPage(page, `${FULL}/chat.html`);
});

test("items drawn outside the element, with buttons that act through its playground", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.evaluate(() =>
    (document.getElementById("proof") as HTMLElement & { run(o: string): Promise<void> }).run(
      "steps",
    ),
  );
  const steps = page.locator("#steps");
  await expect(steps.locator(".pg-item-tree")).toBeVisible();
  const apply = steps.getByRole("button", { name: /^∧R/ });
  await expect(apply).toBeEnabled();
  await apply.click();
  // The playground answered the button; its event brought two goals, drawn here.
  await expect(steps.locator(".pg-item-text").filter({ hasText: /^goal/ })).toHaveCount(2);
});
