import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///agda/Main.agda";
const PROGRAM = "module Main where\n\ndata N : Set where\n  z : N\n  s : N → N\n";

test.skip(
  !hasPackage("agda"),
  "the Agda package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Agda checks a module, and shows a diagnostic", async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  const download = await page.evaluate(() => window.harness.load("agda"));
  expect(download).toMatchObject({ runtime: "wasm+wasm" });

  await page.evaluate(({ uri, text }) => window.harness.editor("agda", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-agda");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword").first()).toHaveText("module");

  // Run: checked by Agda, and its summary printed.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Checked Main: no goals/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // Agda says what a name is, which the grammar cannot: here a constructor.
  await expect(editor.locator(".pg-t-constant", { hasText: /^s$/ })).toBeAttached();

  // An error: Agda's diagnostic under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("\nbad : N\nbad = nothing\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 120_000 });
});

test("a symbol comes for the name that the reader types, and Agda takes it", async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await page.evaluate(async () => {
    await window.harness.load("agda");
    await window.harness.playground("agda", "symbols", { code: "module Main where\n" });
  });
  const playground = page.locator("#symbols");
  const editor = playground.locator(".cm-content");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("f : Set \\to Set\nf = \\lambda A \\to A");
  await expect(editor).toContainText("f : Set → Setf = λ A → A");
  await playground.getByRole("button", { name: "Run" }).click();
  await expect(playground).toContainText("Checked Main: no goals", { timeout: 120_000 });
});
