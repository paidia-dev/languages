import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const LEDGER = `2026-01-01 open Assets:Bank EUR
2026-01-01 open Expenses:Books EUR
2026-01-01 open Income:Bakery EUR

2026-01-02 * "Wages"
  Assets:Bank     500.00 EUR
  Income:Bakery

2026-01-08 * "Bookshop" "A novel"
  Expenses:Books   24.90 EUR
  Assets:Bank

2026-02-01 balance Assets:Bank 475.10 EUR
`;

test.skip(
  !hasPackage("beancount"),
  "the beancount package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("a run gives the balances, the journal follows the cursor, and an edit that breaks the ledger is marked", async ({
  page,
}) => {
  await openHarness(page);
  await page.evaluate(async (code) => {
    await window.harness.load("beancount");
    await window.harness.playground("beancount", "ledger", { code });
  }, LEDGER);
  const playground = page.locator("#ledger");
  const row = (text: RegExp) => playground.getByRole("row").filter({ hasText: text });
  await playground.getByRole("button", { name: "Run" }).click();
  await expect(row(/Bank\s*475\.10/)).toBeVisible({ timeout: 30_000 });
  // A row and the line that opens its account are one.
  await row(/Books/).hover();
  await expect(playground.locator(".cm-content .pg-linked")).toHaveText(
    "2026-01-01 open Expenses:Books EUR",
  );

  await playground.getByRole("tab", { name: "Journal" }).click();
  const editor = playground.locator(".cm-content");
  await editor.getByText("Expenses:Books").last().click();
  await expect(playground.getByRole("row")).toHaveCount(2);
  await expect(row(/A novel/)).toContainText("24.90 EUR");

  await editor.getByText("24.90").dblclick();
  await page.keyboard.insertText("29.40");
  await expect(row(/A novel/)).toContainText("29.40 EUR");
  await expect(playground.locator(".cm-lintRange-error").first()).toHaveText(/^2026-02-01/);
  await expect(playground).toContainText("expected 475.10 EUR, got 470.60 EUR");
});
