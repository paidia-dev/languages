import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const MOLECULES = [
  "# find: [CX3](=O)[OX2H] carboxylic acid",
  "CC(=O)Oc1ccccc1C(=O)O Aspirin",
  "CCO Ethanol",
  "",
].join("\n");

test.skip(
  !hasPackage("smiles"),
  "the package for molecules is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("molecules are drawn, the atom at the cursor is marked, a mistake is underlined and mended", async ({
  page,
}) => {
  await openHarness(page);
  await page.evaluate(async (code) => {
    await window.harness.load("smiles");
    await window.harness.playground("smiles", "molecules", { code });
  }, MOLECULES);
  const playground = page.locator("#molecules");
  const drawings = playground.getByRole("img");

  await playground.getByRole("button", { name: "Run" }).click();
  await expect(drawings).toHaveCount(2);
  await expect(drawings.first()).toHaveAccessibleName(/^Structural formula of Aspirin \(C₉H₈O₄\)/);
  await expect(playground).toContainText("carboxylic acid: 1 place, marked");
  await expect
    .poll(() => drawings.first().evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(100);

  const editor = playground.locator(".cm-content");
  await editor.getByText("Aspirin").click();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await expect(playground).toContainText("At the cursor: a carbon atom");
  await expect(playground.locator(".pg-area.pg-linked")).toHaveAccessibleName("atom 2: carbon");

  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("NaCl");
  await expect(playground.locator(".cm-lintRange-error")).toHaveText("Na");
  await expect(playground).toContainText("Every other atom stands in brackets");
  await playground.getByRole("tab", { name: "Properties" }).click();
  await expect(playground.getByRole("columnheader")).toHaveText(["Property", "Aspirin", "Ethanol"]);
  await expect(playground.getByRole("cell", { name: "180.16" })).toBeVisible();
});
