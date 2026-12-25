/** The test of the policy that every spec has from fixture.ts: a page that breaks it fails its test. */
import { openHarness, test } from "./fixture.ts";

test("a test whose page breaks the policy fails", async ({ page }) => {
  await openHarness(page);
  await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "0";
    document.body.append(script);
  });
  // Last: only what the fixture does at the end may fail, not the page's opening.
  test.fail();
});
