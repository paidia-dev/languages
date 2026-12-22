/**
 * Scopes (the framework's docs/plan.md D63): one engine runs the code of every playground of
 * its language in its scope, and keeps what that code leaves; playgrounds in
 * another scope have an engine of their own.
 */
import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { FULL, hasPackage } from "./sites.ts";

test.skip(!hasPackage("javascript"), "the javascript package is not in the e2e directory");

test("a scope's engine is its own: what one block leaves is seen in its scope only", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openPage(page, `${FULL}/scope.html`);
  const run = async (id: string) => {
    const element = page.locator(`#${id}`);
    await element.locator(".pg-run").click();
    await expect(element.locator(".pg-output")).toHaveAttribute("data-status", "ok");
    return (await element.locator(".pg-output").textContent()) ?? "";
  };
  expect(await run("a")).toContain("set");
  // Another scope: a fresh engine, which never saw the change.
  expect(await run("b")).toContain("undefined");
  // The same scope shares the engine, and what the first block left: the threat scopes answer.
  expect(await run("c")).toContain("seen");
  // Two scopes, two engines: two frames.
  expect(await page.locator("iframe").count()).toBe(2);
});
