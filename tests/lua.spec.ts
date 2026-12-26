import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///lua/main.lua";
const PROGRAM = [
  'local greeting = string.rep("Lua ", 2)',
  "io.write(greeting, 'says ')",
  'print(("hello"):upper())',
  "",
].join("\n");

test.skip(!hasPackage("lua"), "the Lua package is not in the e2e directory (PLAYGROUND_PACKAGES)");

test("Lua runs a program, and shows a syntax error", async ({ page }) => {
  test.setTimeout(120_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("lua"));

  await page.evaluate(({ uri, text }) => window.harness.editor("lua", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-lua");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: both ways of writing, in order.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  // The output arrives in chunks of the run's choosing: compare the text, not the chunks.
  const ran = (): Promise<{ status?: string; text: string }> =>
    editor.getAttribute("data-ran").then((attribute) => {
      const parsed = JSON.parse(attribute ?? "{}") as {
        status?: string;
        streamed?: { data: { text: string } }[];
      };
      return {
        ...(parsed.status === undefined ? {} : { status: parsed.status }),
        text: (parsed.streamed ?? []).map((i) => i.data.text).join(""),
      };
    });
  await expect
    .poll(async () => (await ran()).text, { timeout: 60_000 })
    .toBe("Lua Lua says HELLO\n");
  expect((await ran()).status).toBe("ok");

  // A syntax error: Lua's own message, under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("x = = 1\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

  // A page in German shows the package's titles in German (languages/titles.json).
  await openHarness(page);
  await page.evaluate(async () => {
    document.documentElement.lang = "de";
    await window.harness.playground("lua", "german");
  });
  await expect(page.locator("#german").getByRole("tab").first()).toHaveText("Ausgabe");
});
