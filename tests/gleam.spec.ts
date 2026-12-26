import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///gleam/main.gleam";
const PROGRAM = [
  "import gleam/int",
  "import gleam/io",
  "import gleam/list",
  "",
  "pub fn main() {",
  "  let total = list.fold([1, 2, 3], 0, fn(sum, n) { sum + n })",
  '  io.println("Hello from Gleam: " <> int.to_string(total))',
  "}",
  "",
].join("\n");

test.skip(
  !hasPackage("gleam"),
  "the Gleam package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Gleam runs a program, and shows a type error", async ({ page }) => {
  test.setTimeout(180_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("gleam"));

  await page.evaluate(({ uri, text }) => window.harness.editor("gleam", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-gleam");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: compiled to JavaScript, imported from a blob: URL, and printed.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Hello from Gleam: 6/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // A panic: status error, with what Gleam says of it.
  const boom = await page.evaluate(async () => {
    const uri = "playground:///gleam/boom.gleam";
    window.harness.open(
      "gleam",
      uri,
      'import gleam/io\n\npub fn main() {\n  io.println("before")\n  panic as "boom"\n}\n',
    );
    const { streamed, result } = await window.harness.run("gleam", uri);
    return { status: result.status, text: JSON.stringify(streamed) };
  });
  expect(boom.status).toBe("error");
  expect(boom.text).toContain("before");
  expect(boom.text).toContain("error: panic: boom");

  // A type error: the compiler's diagnostic under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText('pub fn broken() {\n  let n: Int = "one"\n  n\n}\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });
});

test("Gleam's own language server: signature help and formatting", async ({ page }) => {
  test.setTimeout(120_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("gleam"));
  await page.evaluate(({ uri, text }) => window.harness.editor("gleam", uri, text), {
    uri: "playground:///gleam/server.gleam",
    text: "import gleam/list\n\npub fn main() {\n  list.map([1], )\n}\n",
  });
  const editor = page.locator("#editor-gleam");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });

  // Signature help, which only the server offers (the package's own analysis had none), by its
  // key inside the call.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+Shift+Space");
    await expect(editor.locator(".cm-lsp-signature-tooltip")).toContainText(
      "list.map(List(Int), with: fn(Int) -> a) -> List(a)",
      { timeout: 2000 },
    );
  }).toPass({ timeout: 30_000 });

  // Formatting, as `gleam format` writes the text, by its key.
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+a");
  // Text put in the place of coloured text would take an inline style from Chromium.
  await page.keyboard.press("Backspace");
  await page.keyboard.insertText("pub fn main(){\nlet x=1\nx}\n");
  await expect(async () => {
    await page.keyboard.press("Shift+Alt+f");
    await expect(editor.locator(".cm-line").nth(1)).toHaveText("  let x = 1", { timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  await expect(editor.locator(".cm-line").first()).toHaveText("pub fn main() {");
});
