import { expect, test } from "@playwright/test";
import { itemsToText } from "@paidia/core/conformance";
import { openPage } from "@paidia/core/testing";
import { expectVerdicts } from "./check-tests.ts";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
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

test("Go runs a program, shows its assembly, answers hover and completion, and shows a type error", async ({
  page,
}) => {
  test.setTimeout(240_000);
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

  await expectLongPrint(
    page,
    "go",
    "playground:///go/long.go",
    `package main\n\nimport (\n\t"fmt"\n\t"strings"\n)\n\nfunc main() { fmt.Print(strings.Repeat("x", ${LONG})) }\n`,
  );

  await expectVerdicts(page, "go", "playground:///go/check.go", {
    code: "package main\n\nfunc total(xs []int) int { return xs[0] }\n",
    tests: [
      "package main",
      "",
      'import "testing"',
      "",
      "func TestOne(t *testing.T) { if total([]int{1}) != 1 { t.Fail() } }",
      "func TestNone(t *testing.T) { total(nil) }",
      'func TestTwo(t *testing.T) { t.Errorf("total = %d, want 3", total([]int{1, 2})) }',
      "",
    ].join("\n"),
    verdicts: [
      "ok TestOne",
      "FAIL TestNone: panic: runtime error: index out of range [0] with length 0",
      "FAIL TestTwo: total = 1, want 3",
    ],
  });

  // The other outputs: the generated code, linked to its lines, and the optimizer's decisions.
  const output = (id: string) =>
    page.evaluate(
      async ({ uri, id }) => JSON.stringify((await window.harness.run("go", uri, id)).result),
      { uri: URI, id },
    );
  expect(await output("assembly")).toMatch(/TEXT\\tmain\.main.*mappings/);
  expect(await output("optimizer")).toContain("inlining call to fmt.Println");

  // Hover: the signature of `fmt.Println` with its documentation.
  const hover = () => page.evaluate((uri) => window.harness.hover("go", uri, 7, 7), URI);
  await expect
    .poll(async () => JSON.stringify(await hover()), { timeout: 60_000 })
    .toMatch(/func fmt\.Println\(a \.\.\.any\).*Println formats using the default formats/);

  // Completion, with the import it needs.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("var upper = strings.ToUp");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("ToUpper", {
    timeout: 30_000,
  });
  await page.keyboard.press("Escape");
  await page.keyboard.type("\nvar n int = true\n");

  // A type error: gopls's diagnostic, under the text.
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
