import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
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

test("Rust shows a type error, answers hover, expands a macro, and completes a call", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const violations: string[] = [];
  page.on("console", (m) => {
    // Firefox notes that X-Frame-Options yields to frame-ancestors (D18): by design.
    const text = m.text();
    if (
      /Content.Security.Policy|Refused to/i.test(text) &&
      !/Ignoring .x-frame-options./i.test(text)
    )
      violations.push(text);
  });
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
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

  // Hover on `HashMap` in line 9: the standard library's type.
  const line = 9;
  const character = PROGRAM.split("\n")[line]?.indexOf("HashMap") ?? 0;
  const hover = await page.evaluate(
    ({ uri, line, character }) => window.harness.hover("rust", uri, line, character + 2),
    { uri: URI, line, character },
  );
  expect(JSON.stringify(hover)).toContain("HashMap");

  // Expand the macro at its call.
  const call = 10;
  const at = { line: call, character: (PROGRAM.split("\n")[call]?.indexOf("square!") ?? 0) + 2 };
  const expanded = await page.evaluate(
    ({ uri, at }) => window.harness.run("rust", uri, "expand", at),
    { uri: URI, at },
  );
  expect(JSON.stringify(expanded.result)).toMatch(/2\s*\*\s*2/);

  // A function comes with a place for each argument; Tab leads to the next.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(
    "fn add(left: i32, right: i32) -> i32 { left + right }\nfn six() -> i32 { ad",
  );
  await expect(page.locator(".cm-tooltip-autocomplete li[aria-selected]")).toContainText("add", {
    timeout: 60_000,
  });
  await page.waitForTimeout(200); // the list ignores Enter for a moment after it opens
  await page.keyboard.press("Enter");
  await page.keyboard.type("2");
  await page.keyboard.press("Tab");
  await page.keyboard.type("4");
  await expect(editor.locator(".cm-content")).toContainText("fn six() -> i32 { add(2, 4)");

  expect(violations, violations.join("\n")).toEqual([]);
});

test("Rust has nothing to run: Activate, then Refresh expands the macro at the cursor", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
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
