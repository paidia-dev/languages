import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///arm64/main.s";
const PROGRAM = `        mov x1, #6
        mov x2, #7
        mul x0, x1, x2
        adr x3, answer
        str x0, [x3]
        mov x4, #'!'
        msr console, x4
        hlt #0
        .bss
answer: .space 8
`;

test.skip(
  !hasPackage("arm64"),
  "the arm64 package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("ARM assembly runs, and is checked as it is typed", async ({ page }) => {
  test.setTimeout(180_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("arm64"));
  await page.evaluate(({ uri, text }) => window.harness.editor("arm64", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-arm64");
  await expect(editor.locator(".pg-t-keyword").first()).toBeAttached();
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect.poll(() => editor.getAttribute("data-ran"), { timeout: 60_000 }).toContain("!");

  // What is no instruction is an error under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText(".text\nldrs");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });
});

test("a step shows the registers after it, and marks the one it changed", async ({ page }) => {
  await openHarness(page);
  await page.evaluate(async (code) => {
    await window.harness.load("arm64");
    await window.harness.playground("arm64", "steps", { code });
  }, PROGRAM);
  const playground = page.locator("#steps");
  await playground.getByRole("button", { name: "Run" }).click();
  await playground.getByRole("tab", { name: "Steps" }).click();
  await playground.getByRole("button", { name: "Next" }).click();
  // `x1` keeps the 6 of the first step.
  await expect(playground.locator(".pg-state-value").nth(1)).toHaveText("6");
  const changed = playground.locator(".pg-state-changed");
  await expect(changed.locator(".pg-state-name")).toHaveText("x2");
  await expect(changed.locator(".pg-state-value")).toHaveText("7");
});
