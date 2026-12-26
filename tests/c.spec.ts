import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///c/main.c";
const PROGRAM = [
  "#include <stdio.h>",
  "",
  "int main(void) {",
  "  int sides[] = {3, 4, 5};",
  "  for (int i = 0; i < 3; i++)",
  '    printf("%d squared is %d\\n", sides[i], sides[i] * sides[i]);',
  "}",
  "",
].join("\n");

test.skip(!hasPackage("c"), "the C package is not in the e2e directory (PLAYGROUND_PACKAGES)");

test("C runs a program, and shows an error as it is typed", async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("c"));
  await page.evaluate(({ uri, text }) => window.harness.editor("c", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-c");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: compiled, linked, and run.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /5 squared is 25/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // Formatting, as clang-format writes it, by its key: the first variant's, clangd.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("int twice(int n){return n*2;}\n");
  await expect(async () => {
    await page.keyboard.press("Shift+Alt+f");
    await expect(editor.locator(".cm-content")).toContainText(
      "int twice(int n) { return n * 2; }",
      {
        timeout: 2000,
      },
    );
  }).toPass({ timeout: 60_000 });

  // An error under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("int second(void) { return put");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });
});
