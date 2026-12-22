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

test("Rust shows a type error, answers hover, and expands a macro", async ({ page }) => {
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

  expect(violations, violations.join("\n")).toEqual([]);
});
