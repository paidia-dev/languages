import { itemsToText } from "@paidia/core/conformance";
import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///go/main.go";
const PROGRAM = [
  "package main",
  "",
  'import "fmt"',
  "",
  "func main() {",
  "\tnames := make(chan string)",
  '\tgo func() { names <- "gopher" }()',
  "\tfmt.Println(<-names)",
  "}",
  "",
].join("\n");

test.skip(!hasPackage("go"), "the Go package is not in the e2e directory (PLAYGROUND_PACKAGES)");

test("Go runs a program, and shows a type error", async ({ page }) => {
  test.setTimeout(240_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("go"));

  await page.evaluate(({ uri, text }) => window.harness.editor("go", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-go");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: compiled, linked, and run with a goroutine.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /"status":"ok".*gopher\\n/, {
    timeout: 120_000,
  });

  // A panic: status error, what came before it, the trace, and the line.
  const boom = await page.evaluate(async () => {
    const uri = "playground:///go/boom.go";
    const text = 'package main\n\nfunc main() {\n\tprintln("before")\n\tpanic("no")\n}\n';
    window.harness.open("go", uri, text);
    const { streamed, result } = await window.harness.run("go", uri);
    return { status: result.status, items: [...streamed, ...(result.items ?? [])] };
  });
  expect(boom.status).toBe("error");
  expect(itemsToText(boom.items)).toMatch(
    /before\npanic: no\n\ngoroutine 1 \[running\][\s\S]*main\.go:5[\s\S]*\n5:2 error: panic: no\n/,
  );

  // Recursion without end, which each engine stops at a depth of its own, and the next run.
  const deep = await page.evaluate(async () => {
    const uri = "playground:///go/deep.go";
    window.harness.open(
      "go",
      uri,
      "package main\n\nfunc f() int { return f() + 1 }\n\nfunc main() { println(f()) }\n",
    );
    return (await window.harness.run("go", uri)).streamed;
  });
  expect(itemsToText(deep)).toMatch(/stack overflow|stack exceeds/);

  // A type error: gopls's diagnostic, under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("var n int = true\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });
});
