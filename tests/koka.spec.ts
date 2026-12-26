import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///koka/main.kk";
const PROGRAM = [
  "import std/async",
  "import std/time/duration",
  "",
  "fun fst-lens(x : int) : int",
  "  x",
  "",
  "fun main()",
  "  wait(5.milli-seconds)",
  '  println("Hello from Koka")',
  "",
].join("\n");

test.skip(
  !hasPackage("koka"),
  "the Koka package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Koka runs a program, and shows a diagnostic", async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  const download = await page.evaluate(() => window.harness.load("koka"));
  expect(download).toMatchObject({ runtime: "wasm+wasm" });

  await page.evaluate(({ uri, text }) => window.harness.editor("koka", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-koka");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword").first()).toHaveText("import");

  // Run: compiled, evaluated, and printed after a wait.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Hello from Koka/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // A type error: the server's diagnostic under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText('fun bad() : int\n  1 + "one"\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 120_000 });
});
