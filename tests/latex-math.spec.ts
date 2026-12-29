import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

test.skip(
  !hasPackage("latex-math"),
  "the package for formulas is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("a page in German draws a formula, says it in German and in Braille, and underlines a mistake", async ({
  page,
}) => {
  await openHarness(page);
  // The rules for German are a file that the page fetches when they are first asked for.
  await page.evaluate(async (code) => {
    document.documentElement.lang = "de";
    await window.harness.load("latex-math");
    await window.harness.playground("latex-math", "formulas", { code });
  }, "x^2 = \\frac{1}{4}\n");
  const playground = page.locator("#formulas");

  await playground.getByRole("button", { name: "Ausführen" }).click();
  const words = "x Quadrat ist gleich ein viertel";
  await expect(playground.getByRole("math", { name: words }).locator("mfrac")).toBeVisible();
  await expect(playground.getByRole("group", { name: "In Worten" })).toContainText(words);
  await expect(playground.getByRole("group", { name: "Braille" })).toContainText("⠭⠘⠆⠀⠨⠅⠀⠹⠂⠌⠲⠼");

  await playground.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("\n\\alhpa + 1");
  await expect(playground.locator(".cm-lintRange-error")).toHaveText("\\alhpa");
  await expect(playground).toContainText("There is no command \\alhpa here.");
});
