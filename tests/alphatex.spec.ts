import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

test.skip(
  !hasPackage("alphatex"),
  "the alphatex package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("the score is drawn, each note is marked while its wave is played, and a mistake is underlined", async ({
  page,
}) => {
  await openHarness(page);
  await page.evaluate(async () => {
    await window.harness.load("alphatex");
    // Two notes of two seconds each.
    await window.harness.playground("alphatex", "tune", {
      code: '\\title "Two notes"\n\\tempo 60\n0.1.2 3.1.2\n',
    });
  });
  const playground = page.locator("#tune");
  const score = playground.getByRole("img");

  await playground.getByRole("button", { name: "Run" }).click();
  await expect(score).toHaveAccessibleName("Two notes. Tempo 60, 1 bar.");
  await expect
    .poll(() => score.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);

  // A browser that finds no sound device plays in silence after three seconds.
  const marked = playground.locator(".cm-content .pg-linked");
  const seen = playground.locator(".pg-area.pg-linked");
  // The player has one, and the wave below it.
  const play = playground.getByRole("button", { name: "Play" });
  await expect(play).toHaveCount(2);
  await play.last().click();
  await expect(marked).toHaveText("0.1.2");
  await expect(marked).toHaveText("3.1.2", { timeout: 15_000 });
  await expect(seen.first()).toHaveAccessibleName("bar 1, beat 2");
  await expect(marked).toHaveCount(0);
  await expect(seen).toHaveCount(0);

  // What is typed is drawn without a run, and checked by alphaTab's language server.
  const editor = playground.locator(".cm-content");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("| 0.1.2 3.1.2");
  await expect(score).toHaveAccessibleName("Two notes. Tempo 60, 2 bars.");
  await page.keyboard.insertText(" | 0.7.1");
  await expect(playground.locator(".cm-lintRange-error")).toHaveText("7");
});
