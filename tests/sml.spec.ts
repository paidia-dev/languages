import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///sml/main.sml";
const PROGRAM = [
  "fun double n = n * 2",
  "val six = double 3",
  'val () = print "Hello from SML\\n"',
  "",
].join("\n");

test.skip(
  !hasPackage("sml"),
  "the Standard ML package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Standard ML runs a program, and shows a type error", async ({ page }) => {
  test.setTimeout(120_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("sml"));

  await page.evaluate(({ uri, text }) => window.harness.editor("sml", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-sml");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: each declaration's bindings, and what the program printed.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Hello from SML/, { timeout: 60_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as {
    status: string;
    streamed: unknown;
  };
  expect(ran.status).toBe("ok");
  const printed = JSON.stringify(ran.streamed);
  expect(printed).toContain("val double = fn : int -> int");
  expect(printed).toContain("val six = 6 : int");

  // A type error: SOSML's diagnostic under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type('val bad : int = "one"\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });
});
