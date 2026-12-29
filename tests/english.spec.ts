import { openPage } from "@paidia/core/testing";
import { expect, test } from "./fixture.ts";
import { FULL, hasPackage } from "./sites.ts";

const TEXT = "I recieved a colour picture on monday.\n";

test.skip(
  !hasPackage("english"),
  "the english package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("what Harper finds is underlined, listed in the dialect that the reader chose, and corrected from the editor", async ({
  page,
}) => {
  await openPage(page, `${FULL}/files.html`);
  await page.evaluate((text) => {
    const playground = document.createElement("paidia-playground");
    playground.setAttribute("language", "english");
    playground.setAttribute("base", "/");
    playground.setAttribute("inputs", "");
    playground.setAttribute("toolbar", "run code-actions");
    playground.textContent = text;
    document.querySelector("main")?.append(playground);
  }, TEXT);
  const playground = page.locator("paidia-playground");
  const button = (name: string) => playground.getByRole("button", { name, exact: true });
  // Its name also has the size of the download until that is there.
  const run = playground.getByRole("button", { name: /^Run/ });
  const cell = (name: string) => playground.getByRole("cell", { name, exact: true });
  const marks = playground.locator(".cm-lintRange-warning");

  await run.click();
  await expect(cell("“colour”")).toBeVisible();
  await expect(marks).toHaveText(["recieved", "colour", "monday"]);

  await playground.getByRole("radio", { name: "British" }).check();
  await expect(marks).toHaveText(["recieved", "monday"]);
  await run.click();
  await expect(cell("“recieved”")).toBeVisible();
  await expect(cell("“colour”")).toHaveCount(0);

  await marks.first().click();
  await button("Code actions").click();
  await playground.getByText("Take the first suggestion everywhere").click();
  await expect(playground.locator(".cm-content")).toHaveText(
    "I received a colour picture on Monday.",
  );
  await expect(marks).toHaveCount(0);
  await expect(playground).toContainText("Harper finds nothing to correct in 7 words.");
});
