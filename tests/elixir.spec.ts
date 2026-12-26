import { openPage } from "@paidia/core/testing";
import { expect, test } from "./fixture.ts";
import { FULL, hasPackage } from "./sites.ts";
import { isolatedSite, variant } from "./variant.ts";

test.skip(
  !hasPackage("elixir"),
  "the Elixir package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

// It needs an isolated frame, which the harness page does not open: the element's page.
test("Elixir runs a program, and marks what is wrong", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "only Chromium isolates the frame");
  test.setTimeout(300_000);
  await openPage(page, `${FULL}/elixir.html`);
  const program = page.locator("#program");
  const code = program.locator(".cm-content");
  const output = program.locator(".pg-output");
  await expect(code).toBeVisible();
  await expect(program.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();
  await program.locator(".pg-run").click();
  await expect(output).toContainText("area 9", { timeout: 120_000 });
  await expect(output).toContainText("55");
  expect(await variant(program)).toMatchObject({ index: 0, lacks: [] });

  // An error of syntax, under the text.
  await code.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("Enum.map([1, 2]\n");
  await expect(program.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });
});

test("Elixir says that it cannot run where the frame has no threads, and runs on an isolated page", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  test.skip(browserName === "chromium", "Chromium isolates the frame");
  test.setTimeout(300_000);
  await openPage(page, `${FULL}/elixir.html`);
  const program = page.locator("#program");
  await expect(program.locator(".cm-content")).toBeVisible();
  await program.locator(".pg-run").click();
  await expect(program).toContainText("cannot run here", { timeout: 60_000 });

  const site = await isolatedSite();
  await openPage(page, `${site.url}/elixir.html`);
  await expect(program.locator(".cm-content")).toBeVisible();
  await program.locator(".pg-run").click();
  await expect(program.locator(".pg-output")).toContainText("area 9", { timeout: 120_000 });
  await site.close();
});
