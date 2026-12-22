import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";
import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";

const SITE = FULL;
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

test("Koka runs a program, answers hover, and shows a diagnostic", async ({ page }) => {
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

  // Hover: the server's answer for `println`.
  const hover = await page.evaluate((uri) => window.harness.hover("koka", uri, 8, 4), URI);
  expect(JSON.stringify(hover)).toContain("println");

  // Completion takes `-` as part of a word (the manifest's wordChars).
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("fun use()\n  fst-l");
  await page.keyboard.press("Control+Space");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("fst-lens", {
    timeout: 60_000,
  });
  await page.keyboard.press("Escape");
  await page.keyboard.insertText("\n");

  // A type error: the server's diagnostic under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText('fun bad() : int\n  1 + "one"\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 120_000 });

  await expectLongPrint(
    page,
    "koka",
    "playground:///koka/long.kk",
    `fun main()\n  println("x".repeat(${LONG}))\n`,
  );

  expect(violations, violations.join("\n")).toEqual([]);
});
