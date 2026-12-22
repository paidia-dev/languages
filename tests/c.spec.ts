import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///c/main.c";
const PROGRAM = [
  "#include <stdio.h>",
  "",
  "int main(void) {",
  "  int sides[] = {3, 4, 5};",
  "  for (int i = 0; i < 3; i++)",
  '    printf("%d squared is %d\\n", sides[i], sides[i] * sides[i]);',
  "}",
  "",
].join("\n");

test.skip(!hasPackage("c"), "the C package is not in the e2e directory (PLAYGROUND_PACKAGES)");

test("C runs a program, shows what clang makes of it, and an error as it is typed", async ({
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
  await page.evaluate(() => window.harness.load("c"));
  await page.evaluate(({ uri, text }) => window.harness.editor("c", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-c");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: compiled, linked, and run.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /5 squared is 25/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // Undefined behaviour: what was printed before, then the message, linked to its line.
  const overflow = await page.evaluate(async () => {
    const uri = "playground:///c/overflow.c";
    const text =
      '#include <stdio.h>\nint main(int argc, char *argv[]) {\n  printf("before");\n  return 2147483647 + argc;\n}\n';
    window.harness.open("c", uri, text);
    const { streamed, result } = await window.harness.run("c", uri);
    return { status: result.status, items: [...streamed, ...(result.items ?? [])] };
  });
  expect(overflow.status).toBe("error");
  expect(JSON.stringify(overflow.items)).toMatch(/before.*signed integer overflow/);
  expect(overflow.items.at(-1)?.source?.start.line).toBe(3);

  await expectLongPrint(
    page,
    "c",
    "playground:///c/long.c",
    `#include <stdio.h>\nint main(void) {\n  for (int i = 0; i < ${LONG}; i++) putchar('x');\n}\n`,
  );

  // Each step of the compiler's, with its lines linked to the source.
  for (const [output, part] of [
    ["compile", ""],
    ["wasm", "end_function"],
    ["llvm-ir", "define hidden"],
    ["preprocessed", "sides[i] * sides[i]"],
  ] as const) {
    const listing = await page.evaluate(
      async ({ uri, output }) => {
        const { result } = await window.harness.run("c", uri, output);
        return { status: result.status, text: JSON.stringify(result.items) };
      },
      { uri: URI, output },
    );
    expect(listing.status, output).toBe("ok");
    expect(listing.text).toContain(part);
  }

  // Hover: the declaration of `printf`.
  const hover = await page.evaluate((uri) => window.harness.hover("c", uri, 5, 6), URI);
  expect(JSON.stringify(hover)).toContain("int printf(const char *restrict, ...)");

  // Formatting, as clang-format writes it, by its key: the first variant's, clangd.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("int twice(int n){return n*2;}\n");
  await expect(async () => {
    await page.keyboard.press("Shift+Alt+f");
    await expect(editor.locator(".cm-content")).toContainText(
      "int twice(int n) { return n * 2; }",
      {
        timeout: 2000,
      },
    );
  }).toPass({ timeout: 60_000 });

  // Completion, then an error under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("int second(void) { return put");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("putchar", {
    timeout: 60_000,
  });
  await page.keyboard.press("Escape");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
