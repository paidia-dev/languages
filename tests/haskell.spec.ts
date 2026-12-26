import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///haskell/main.hs";
const PROGRAM = 'main :: IO ()\nmain = putStrLn "Hello from GHC"\n';

test.skip(
  !hasPackage("haskell"),
  "the Haskell package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Haskell runs a program and shows a diagnostic", async ({ page }) => {
  test.setTimeout(600_000);
  await openHarness(page);
  const started = Date.now();
  const download = await page.evaluate(() => window.harness.load("haskell"));
  console.log(`haskell: ready after ${Date.now() - started} ms`);
  expect(download).toMatchObject({ runtime: "wasm" });

  await page.evaluate(({ uri, text }) => window.harness.editor("haskell", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-haskell");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-string").first()).toBeAttached();

  // Run: compiled by GHC, interpreted, and printed.
  await editor.locator(".cm-content").click();
  const pressed = Date.now();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Hello from GHC/, { timeout: 300_000 });
  console.log(
    `haskell: first run took ${Date.now() - pressed} ms, ${Date.now() - started} ms after the load began`,
  );
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // A type error: GHC's diagnostic under the text, while typing.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText('bad :: Int\nbad = 1 + "one"\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 300_000 });
});
