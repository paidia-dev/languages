import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///rust/main.rs";
const PROGRAM = [
  "use std::collections::HashMap;",
  "",
  "macro_rules! square {",
  "    ($x:expr) => {",
  "        $x * $x",
  "    };",
  "}",
  "",
  "fn main() {",
  "    let mut counts: HashMap<&str, usize> = HashMap::new();",
  '    counts.insert("four", square!(2));',
  '    let n: String = counts["four"];',
  "}",
  "",
].join("\n");

test.skip(
  !hasPackage("rust"),
  "the Rust package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Rust shows a type error", async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("rust"));

  await page.evaluate(({ uri, text }) => window.harness.editor("rust", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-rust");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // The type error: `usize` is not `String`, underlined by rust-analyzer.
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 180_000 });
});

test("Rust has nothing to run: Activate, then Refresh expands the macro at the cursor", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await page.evaluate((code) => window.harness.playground("rust", "macro", { code }), PROGRAM);
  const rust = page.locator("#macro");
  const toolbar = rust.locator(".pg-toolbar");
  await expect(toolbar.getByRole("button", { name: /^Run/ })).toHaveCount(0);
  await toolbar.getByRole("button", { name: /^Activate/ }).click();
  await expect(rust.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 180_000 });

  await rust.locator(".cm-line", { hasText: "square!(2)" }).getByText("square").click();
  await rust.locator(".pg-output").getByRole("button", { name: "Refresh" }).click();
  await expect(rust.locator(".pg-output")).toContainText(/2\s*\*\s*2/, { timeout: 60_000 });
});
