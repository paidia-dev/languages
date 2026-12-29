import { openPage } from "@paidia/core/testing";
import { expect, test } from "./fixture.ts";
import { FULL, hasPackage } from "./sites.ts";

const WORKFLOW = [
  "on: [push, pull_request]",
  "jobs:",
  "  test:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - uses: actions/checkout@v6",
  "  deploy:",
  "    needs: test",
  "    if: github.ref == 'refs/heads/main'",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - run: ./deploy.sh",
  "",
].join("\n");

test.skip(
  !hasPackage("github-actions"),
  "the package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("the graph follows the event that the reader names, and GitHub's server checks and completes", async ({
  page,
}) => {
  await openPage(page, `${FULL}/files.html`);
  await page.evaluate((code) => {
    const playground = document.createElement("paidia-playground");
    playground.setAttribute("language", "github-actions");
    playground.setAttribute("base", "/");
    playground.setAttribute("inputs", "");
    playground.textContent = code;
    document.querySelector("main")?.append(playground);
  }, WORKFLOW);
  const playground = page.locator("paidia-playground");
  const output = playground.locator(".pg-output");

  await playground.getByRole("button", { name: "Run" }).click();
  await expect(output).toContainText("GitHub starts both jobs.");
  await expect(output.locator("svg")).toContainText("deploy");
  await playground.getByLabel("Event", { exact: true }).fill("pull_request");
  await playground.getByRole("button", { name: "Run" }).click();
  await expect(output).toContainText("GitHub starts 1 of 2 jobs.");
  await expect(output.locator("svg")).toContainText("skipped");
  await playground.getByRole("tab", { name: "Expressions" }).click();
  await expect(output.getByRole("row").nth(1)).toContainText("false");

  // The server's own checks go further than the parser's: an action needs its version.
  await playground.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("\n      - uses: actions/checkout");
  await expect(playground.locator(".cm-lintRange-error")).toHaveText("actions/checkout");
  await page.keyboard.insertText("@v6\n        wi");
  await page.keyboard.press("Control+Space");
  await expect(page.locator(".cm-tooltip-autocomplete li[aria-selected]")).toContainText("with");
});
