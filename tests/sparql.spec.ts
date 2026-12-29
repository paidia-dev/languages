import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const QUERY = [
  "PREFIX ex: <http://example.org/>",
  "SELECT ?student WHERE {",
  "  ?student ex:advisor ex:church .",
  "}",
  "",
].join("\n");

test.skip(
  !hasPackage("sparql"),
  "the sparql package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("a query is answered and the data drawn; the editor completes the names of the data without a network", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  await openHarness(page);
  await page.evaluate(async (code) => {
    await window.harness.load("sparql");
    await window.harness.playground("sparql", "query", { code });
  }, QUERY);
  const playground = page.locator("#query");

  await playground.getByRole("button", { name: "Run" }).click();
  await expect(playground.getByRole("cell", { name: "ex:turing" })).toBeVisible();
  await expect(playground.getByRole("row")).toHaveCount(4);
  await playground.getByRole("tab", { name: "Data" }).click();
  await expect(playground.getByRole("img").first()).toBeVisible();

  // The language server asks Oxigraph beside it, as it would ask an endpoint.
  const editor = playground.locator(".cm-content");
  await editor.getByText("advisor").click();
  await page.keyboard.press("End");
  await page.keyboard.insertText("\n  ?student ex:doct");
  await page.keyboard.press("ControlOrMeta+Space");
  await expect(page.getByRole("option", { name: /ex:doctorate/ })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.keyboard.insertText("orate foaf:x");
  await expect(playground.locator(".cm-lintRange-error").first()).toBeAttached();
  expect(asked.filter((url) => url.includes("data.invalid"))).toEqual([]);
});
