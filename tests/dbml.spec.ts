/**
 * DBML (docs/plan.md L112): a Run draws the tables, which then follow the typing; a reference marks its two
 * tables; the SQL is for the database that the reader chooses; a mistake is underlined.
 */
import { openPage } from "@paidia/core/testing";
import { expect, test } from "./fixture.ts";
import { FULL, hasPackage } from "./sites.ts";

test.skip(
  !hasPackage("dbml"),
  "the dbml package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

const SCHEMA =
  "Table a {\n  id int [pk, increment]\n}\nTable b {\n  of int [not null, ref: ?> a.id]\n}";

test("tables are drawn, follow the text, and become SQL for a chosen database", async ({
  page,
}) => {
  await openPage(page, `${FULL}/files.html`);
  await page.evaluate((text) => {
    const playground = document.createElement("paidia-playground");
    playground.setAttribute("language", "dbml");
    playground.setAttribute("base", "/");
    playground.setAttribute("inputs", "options");
    playground.textContent = text;
    document.querySelector("main")?.append(playground);
  }, SCHEMA);
  const playground = page.locator("paidia-playground");
  await expect(playground.locator("[class*=pg-t-]").first()).toBeAttached();

  await playground.locator(".pg-run").click();
  const drawing = playground.locator(".pg-output img:visible");
  await expect(drawing).toHaveAttribute("alt", "2 tables with 1 reference", { timeout: 30_000 });
  // The browser reads the picture.
  await expect
    .poll(() => drawing.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(100);

  await playground.locator(".cm-line").nth(2).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Table c { x int [ref: ?> d.id] }");
  await expect(playground.locator(".cm-lintRange-error").first()).toHaveText("d", {
    timeout: 30_000,
  });
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("a");
  await expect(drawing).toHaveAttribute("alt", "3 tables with 2 references");
  await expect(playground.locator(".pg-area")).toHaveCount(3);
  await expect(playground.locator(".pg-area.pg-linked")).toHaveCount(2);

  await playground.getByRole("tab", { name: "SQL", exact: true }).click();
  await playground.getByText("MySQL", { exact: true }).click();
  await playground.locator(".pg-run").click();
  await expect(playground.locator(".pg-output:visible")).toContainText(
    "`id` int PRIMARY KEY AUTO_INCREMENT",
  );
});
