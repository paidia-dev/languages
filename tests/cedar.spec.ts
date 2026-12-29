import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const POLICIES = [
  '@id("all")',
  "permit (principal, action, resource);",
  "",
  '@id("private stays private")',
  "forbid (principal, action, resource)",
  "when { resource.private && resource.owner != principal };",
  "",
].join("\n");

test.skip(
  !hasPackage("cedar"),
  "the cedar package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("the requests are decided as the reader types, a row marks its policy, the schema finds a mistake", async ({
  page,
}) => {
  await openHarness(page);
  await page.evaluate(async (code) => {
    await window.harness.load("cedar");
    await window.harness.playground("cedar", "rules", { code });
  }, POLICIES);
  const playground = page.locator("#rules");
  const editor = playground.locator(".cm-content");
  const row = (text: RegExp) => playground.getByRole("row").filter({ hasText: text });

  await playground.getByRole("button", { name: "Run" }).click();
  const denied = row(/bob.*view.*diary\.jpg/);
  await expect(denied).toContainText("deny");
  await expect(denied).toContainText("“private stays private”");
  await expect(row(/bob.*view.*beach\.jpg/)).toContainText("allow");
  await denied.hover();
  await expect(editor.locator(".pg-linked", { hasText: "private stays private" })).toBeVisible();

  await playground.getByRole("tab", { name: "Entities" }).click();
  await expect(playground.getByRole("img").first()).toBeVisible();

  // The schema knows no such attribute: the word is underlined, and the outputs say it too.
  await editor.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText(
    "permit (principal, action, resource) when { resource.privat };\n",
  );
  await expect(playground.locator(".cm-lintRange-error").first()).toBeAttached();
  await playground.getByRole("tab", { name: "Policies" }).click();
  await expect(playground.getByRole("tabpanel").last()).toContainText("did you mean `private`?");
});
