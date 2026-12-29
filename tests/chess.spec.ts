import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const GAME = ["1. e4 e5 2. Qh5 Nc6", "3. Bc4 Nf6 $4 {forgets f7}", "4. Qxf7# 1-0", ""].join("\n");

test.skip(
  !hasPackage("chess"),
  "the chess package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("the board follows the cursor and the edits, a step marks its move, an illegal move is underlined", async ({
  page,
}) => {
  await openHarness(page);
  await page.evaluate(async (code) => {
    await window.harness.load("chess");
    await window.harness.playground("chess", "game", { code });
  }, GAME);
  const playground = page.locator("#game");
  const board = playground.getByRole("img");

  // A run shows the end of the game: the drawing loads, and its text names what is on it.
  await playground.getByRole("button", { name: "Run" }).click();
  await expect(board).toHaveAccessibleName(/^4\. Qxf7#: .*Checkmate: White wins\. White: king e1,/);
  await expect
    .poll(() => board.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);

  const editor = playground.locator(".cm-content");
  await editor.getByText("Nf6").click();
  await expect(board).toHaveAccessibleName(/^3\.\.\. Nf6\?\?: White to move\./);
  await expect(playground).toContainText("Black's knight goes from g8 to f6. A blunder.");

  await playground.getByRole("tab", { name: "Game" }).click();
  await playground.getByRole("button", { name: "Next" }).click();
  await expect(board).toHaveAccessibleName(/^1\. e4: Black to move\./);
  await playground.getByRole("tab", { name: "Moves" }).click();
  await expect(playground.getByRole("row")).toHaveCount(8);

  // A second game typed after the first: its illegal move is marked, and the outputs are made anew.
  await editor.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("1. d4 Nf5\n");
  await expect(playground.locator(".cm-lintRange-error")).toHaveText("Nf5");
  await expect(playground.getByRole("row")).toHaveCount(9);
  await playground.getByRole("tab", { name: "Position" }).click();
  await expect(board).toHaveAccessibleName(/^Game 2, 1\. d4: Black to move\./);
});
