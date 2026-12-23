/**
 * HTML and CSS (docs/plan.md L68), on a page that tests/prepare.ts writes: the drawn page follows
 * what the reader types, a mistake is marked, the tree says what the browser added, and rules
 * style the markup in the file beside them. PHP's printed page is drawn the same way.
 */
import { expect, type Page, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { FULL, hasPackage } from "./sites.ts";

test.skip(
  !hasPackage("html") || !hasPackage("css"),
  "the HTML and CSS packages are not in the e2e directory (PLAYGROUND_PACKAGES)",
);

/** The document that a playground's page is drawn in, a frame in the renderer frame. */
const drawn = (page: Page, id: string) =>
  page.frameLocator(`#${id} iframe.pg-render-frame`).frameLocator("iframe");

/** Presses Run, and puts the cursor at the end of the code. */
async function start(page: Page, id: string) {
  const playground = page.locator(`#${id}`);
  await playground.locator(".pg-run").click();
  // A line of the code: above it in the same box is the folded file.
  await playground.locator(".cm-line").last().click({ timeout: 30_000 });
  await page.keyboard.press("ControlOrMeta+End");
}

const violations = (page: Page) => {
  const found: string[] = [];
  page.on("console", (m) => {
    // Firefox notes that X-Frame-Options yields to frame-ancestors (D18): by design.
    const text = m.text();
    if (
      /Content.Security.Policy|Refused to/i.test(text) &&
      !/Ignoring .x-frame-options./i.test(text)
    )
      found.push(text);
  });
  return found;
};

test("a page follows its text in place, a mistake is marked, a completion goes on, and the tree says what was added", async ({
  page,
}) => {
  const found = violations(page);
  await openPage(page, `${FULL}/html.html`);
  await start(page, "page");
  const button = drawn(page, "page").locator(".save");
  await expect(button).toHaveCSS("color", "rgb(1, 2, 3)");
  await button.evaluate((element) => Object.assign(element, { kept: true }));

  await page.keyboard.press("Home");
  await page.keyboard.type(".save { colr: red; color: rgb(4, 5, 6) }");
  await expect(button).toHaveCSS("color", "rgb(4, 5, 6)");
  expect(await button.evaluate((element) => "kept" in element), "the same button").toBe(true);
  const marks = page.locator("#page .cm-lintRange");
  await expect(marks).toHaveText("colr", { timeout: 30_000 });
  // The element takes in the rest of the page.
  await page.keyboard.press("End");
  await page.keyboard.press("Backspace");
  await expect(marks).toHaveText(["style", "colr"]);
  await page.keyboard.type(">");
  await expect(marks).toHaveText(["colr"]);

  // An attribute comes with a place for its value; Tab leads behind it.
  await page.keyboard.type("<p cl");
  await expect(page.locator(".cm-tooltip-autocomplete li[aria-selected]")).toContainText("class");
  await page.waitForTimeout(200); // the list ignores Enter for a moment after it opens
  await page.keyboard.press("Enter");
  await page.keyboard.type("note");
  await page.keyboard.press("Tab");
  await page.keyboard.type(">Typed</p>");
  await expect(drawn(page, "page").locator("p.note")).toHaveText("Typed");

  await page.locator("#page").getByRole("tab", { name: "Tree" }).click();
  await expect(page.locator("#page .pg-item-tree")).toContainText("<tbody>, added by the browser");
  expect(found, found.join("\n")).toEqual([]);
});

test("rules style the markup in the file beside them, whose classes are offered", async ({
  page,
}) => {
  const found = violations(page);
  await openPage(page, `${FULL}/html.html`);
  await start(page, "rules");
  const note = drawn(page, "rules").locator("p.note");
  await expect(note).toHaveText("Given");
  await expect(note).toHaveCSS("color", "rgb(1, 2, 3)");

  await page.keyboard.press("Enter");
  await page.keyboard.type(".no");
  // Asked again until the language server, which starts with the editor, is there to answer.
  await expect(async () => {
    await page.keyboard.press("Control+Space");
    await expect(page.locator(".cm-tooltip-autocomplete")).toContainText(".note", {
      timeout: 1000,
    });
  }).toPass({ timeout: 30_000 });
  await page.keyboard.type("te { color: rgb(4, 5, 6) }");
  await expect(note).toHaveCSS("color", "rgb(4, 5, 6)");
  expect(found, found.join("\n")).toEqual([]);
});

test("the page that a PHP program prints is shown without its text", async ({ page }) => {
  test.skip(!hasPackage("php"), "the PHP package is not in the e2e directory");
  test.setTimeout(120_000);
  await openPage(page, `${FULL}/html.html`);
  await page.locator("#printed .pg-run").click();
  await expect(drawn(page, "printed").locator("p")).toHaveText("42", { timeout: 60_000 });
  await expect(page.locator("#printed .pg-output")).not.toContainText("doctype");
});
