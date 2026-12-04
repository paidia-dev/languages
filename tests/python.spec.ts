import { expect, test } from "@playwright/test";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///python/main.py";
const PROGRAM = [
  "import asyncio",
  "",
  "async def main() -> None:",
  "    await asyncio.sleep(0.01)",
  '    greeting: str = "Hello from Python"',
  "    print(greeting)",
  "",
  "asyncio.run(main())",
  "",
].join("\n");

test.skip(
  !hasPackage("python"),
  "the Python package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Python runs a program, answers hover, and shows a type error", async ({ page }) => {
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
  await page.goto(`${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("python"));

  await page.evaluate(({ uri, text }) => window.harness.editor("python", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-python");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();
  // ty's semantic tokens: the module is a namespace, which the grammar cannot tell.
  await expect(editor.locator(".pg-t-type").first()).toHaveText("asyncio", { timeout: 30_000 });

  // Run: Pyodide executes it (a top-level asyncio.run included) and it prints.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Hello from Python/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // An exception: status error, its traceback, and a diagnostic at its line.
  const boom = await page.evaluate(async () => {
    const uri = "playground:///python/boom.py";
    window.harness.open("python", uri, 'print("before")\nraise ValueError("boom")\n');
    const { streamed, result } = await window.harness.run("python", uri);
    return {
      status: result.status,
      text: JSON.stringify(streamed),
      result: JSON.stringify(result),
    };
  });
  expect(boom.status).toBe("error");
  expect(boom.text).toContain("before");
  expect(boom.text).toContain("ValueError: boom");
  expect(boom.result).toContain("application/vnd.playground.diagnostics+json");

  // Hover: ty's answer for `print`.
  const hover = await page.evaluate((uri) => window.harness.hover("python", uri, 5, 6), URI);
  expect(JSON.stringify(hover)).toContain("print");

  // A type error: ty's diagnostic under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText('n: int = "one"\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 120_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
