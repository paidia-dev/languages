import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///llvm-ir/main.ll";
const PROGRAM = [
  '@format = constant [15 x i8] c"%d squared: %d\\00"',
  "declare i32 @printf(ptr, ...)",
  "",
  "define i32 @main() {",
  "entry:",
  "  %side = alloca i32",
  "  store i32 12, ptr %side",
  "  %n = load i32, ptr %side",
  "  %area = mul nsw i32 %n, %n",
  "  call i32 (ptr, ...) @printf(ptr @format, i32 %n, i32 %area)",
  "  ret i32 0",
  "}",
  "",
].join("\n");

test.skip(
  !hasPackage("llvm-ir"),
  "the LLVM IR package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("LLVM IR runs, and shows an error as it is typed", async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("llvm-ir"));
  await page.evaluate(({ uri, text }) => window.harness.editor("llvm-ir", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-llvm-ir");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: compiled, linked, and run.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /12 squared: 144/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // An error under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(
    "define i32 @one() {\n  ret i32 1\n}\ndefine void @two() {\n  call i32 @on",
  );
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });
});
