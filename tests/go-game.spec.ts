/**
 * The board game Go (docs/plan.md L100): a Run shows the end of the game on a board, which then follows
 * the cursor; a move that the rules forbid is underlined; the game goes on step by step.
 */
import { openPage } from "@paidia/core/testing";
import { expect, test } from "./fixture.ts";
import { FULL, hasPackage } from "./sites.ts";

test.skip(
  !hasPackage("go-game"),
  "the go-game package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

const GAME = "(;SZ[9]AB[dc][cd][de]AW[ec][fd][ee][dd]\n;B[ed]\n;W[gg];B[cg]\n;W[dd])";

test("a board follows the cursor, a forbidden move is underlined, and the game goes step by step", async ({
  page,
}) => {
  await openPage(page, `${FULL}/files.html`);
  await page.evaluate((text) => {
    const playground = document.createElement("paidia-playground");
    playground.setAttribute("language", "go-game");
    playground.setAttribute("base", "/");
    playground.textContent = text;
    document.querySelector("main")?.append(playground);
  }, GAME);
  const playground = page.locator("paidia-playground");
  await expect(playground.locator("[class*=pg-t-]").first()).toBeAttached();

  await playground.locator(".pg-run").click();
  const board = playground.locator(".pg-output img:visible");
  await expect(board).toHaveAttribute("alt", /White 4 at D6 takes 1 stone\. Black is next\./, {
    timeout: 30_000,
  });
  expect(await board.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(200);

  // To the end of the second line, behind Black's first move.
  await playground.locator(".cm-line").nth(1).click();
  await page.keyboard.press("End");
  await expect(board).toHaveAttribute("alt", /Black 1 at E6 takes 1 stone\. White is next\./);

  // White may not take back at once.
  await page.keyboard.type(";W[dd]");
  await expect(playground.locator(".cm-lintRange-error").first()).toHaveText("W[dd]", {
    timeout: 30_000,
  });
  await expect(board).toHaveAttribute("alt", /White 2 at D6/);

  await playground.getByRole("tab", { name: "Game" }).click();
  await playground.getByRole("button", { name: "Next" }).click();
  await expect(board).toHaveAttribute("alt", /Black 1 at E6 takes 1 stone\./);
  await expect(playground.locator(".pg-output")).toContainText("Step 2 of 6");
});
