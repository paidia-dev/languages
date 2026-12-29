import { openPage } from "@paidia/core/testing";
import { expect, test } from "./fixture.ts";
import { FULL, hasPackage } from "./sites.ts";

const MESSAGE = [
  ".input {$count :number}",
  ".match $count",
  "one  {{Masz {$count} plik.}}",
  "few  {{Masz {$count} pliki.}}",
  "*    {{Masz {$count} plików.}}",
  "",
].join("\n");

test.skip(
  !hasPackage("messageformat"),
  "the package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("a message follows the number and the language, all its forms are listed, a mistake is marked", async ({
  page,
}) => {
  await openPage(page, `${FULL}/files.html`);
  await page.evaluate((code) => {
    const playground = document.createElement("paidia-playground");
    playground.setAttribute("language", "messageformat");
    playground.setAttribute("base", "/");
    playground.setAttribute("argv", "pl");
    playground.setAttribute("inputs", "");
    playground.textContent = code;
    document.querySelector("main")?.append(playground);
  }, MESSAGE);
  const playground = page.locator("paidia-playground");
  const output = playground.locator(".pg-output");
  const run = playground.getByRole("button", { name: "Run" });

  // The plural forms are the browser's own.
  await run.click();
  await expect(output).toContainText("Masz 1 plik.");
  await playground.getByLabel("Number").fill("22");
  await run.click();
  await expect(output).toContainText("Masz 22 pliki.");
  await playground.getByRole("tab", { name: "All forms" }).click();
  await expect(output.getByRole("row")).toHaveCount(5);
  await playground.getByLabel("Arguments").fill("en");
  await run.click();
  await expect(output.getByRole("row")).toHaveCount(3);

  await playground.locator(".cm-content").getByText("few").dblclick();
  await page.keyboard.insertText("few many");
  await expect(playground.locator(".cm-lintRange-error")).toHaveText(
    "few many  {{Masz {$count} pliki.}}",
  );
});
