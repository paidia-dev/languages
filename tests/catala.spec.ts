import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const LAW = `# A fee

## Article 1. The fee

\`\`\`catala
declaration scope Fee:
  input is_child content boolean
  output fee content money

scope Fee:
  definition fee equals $2.00
\`\`\`

## Article 2. Children

\`\`\`catala
scope Fee:
  exception definition fee under condition is_child
  consequence equals $0.50
\`\`\`

\`\`\`catala
#[test]
declaration scope Ada:
  output ticket content Fee

scope Ada:
  definition ticket equals output of Fee with { -- is_child: false }
\`\`\`
`;

test.skip(
  !hasPackage("catala"),
  "the catala package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("a run says what a law gives and by which article, and an edit gives another article", async ({
  page,
}) => {
  await openHarness(page);
  await page.evaluate(async (code) => {
    await window.harness.load("catala");
    await window.harness.playground("catala", "law", { code });
  }, LAW);
  const playground = page.locator("#law");
  const output = playground.locator(".pg-output");
  await playground.getByRole("button", { name: "Run" }).click();
  await expect(output).toContainText("fee = $2.00", { timeout: 30_000 });

  await playground.getByRole("tab", { name: "Why" }).click();
  await expect(output).toContainText("Article 2. Children: does not apply");
  // A value and its place in the law are one: pointing at it marks the definition.
  await output.getByText("fee = $2.00 · Article 1. The fee").hover();
  await expect(playground.locator(".cm-content .pg-linked")).toHaveText("$2.00");

  const editor = playground.locator(".cm-content");
  await editor.getByText("false").dblclick();
  await page.keyboard.insertText("true");
  await expect(output).toContainText("fee = $0.50 · Article 2. Children");

  await editor.getByText("true").dblclick();
  await page.keyboard.insertText("5");
  await expect(playground.locator(".cm-lintRange-error").first()).toHaveText("5");
});
